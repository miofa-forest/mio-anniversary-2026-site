import * as v from 'valibot';
import { form, getRequestEvent, query } from '$app/server';
import {
	ContactType,
	getStore,
	InvalidSubmissionId,
	InvalidSubmissionToken,
	SubmissionStatus,
} from '$lib/submissions';
import {
	checkTokenAttemptRateLimit,
	decodeEditToken,
	encodeEditToken,
	InvalidEncodedToken
} from '$lib/server/tokens';
import { getStore as getAssetStore } from '$lib/assetStore';

function getRateLimitKey(scope: string): string {
	try {
		const event = getRequestEvent();
		return `${scope}:${event.getClientAddress()}`;
	} catch {
		return `${scope}:unknown`;
	}
}

const AVATAR_MAX_DIMENSION = 400;

const OptionalTrimmedString = (max: number) =>
	v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(max),
			v.transform((s) => (s.length > 0 ? s : undefined))
		)
	);

const ContactTypeSchema = v.optional(
	v.pipe(
		v.string(),
		v.trim(),
		v.transform((s) => (s.length > 0 ? s : undefined)),
		v.optional(v.picklist([ContactType.TWITTER, ContactType.DISCORD, ContactType.EMAIL]))
	)
);

const MessageSchema = v.pipe(
	v.string(),
	v.trim(),
	v.nonEmpty('Message is required'),
	v.maxLength(1000, 'Message must be 1000 characters or fewer')
);

const SubmissionFieldsSchema = v.pipe(
	v.object({
		displayName: OptionalTrimmedString(80),
		country: OptionalTrimmedString(80),
		contactType: ContactTypeSchema,
		contactInfo: OptionalTrimmedString(120),
		message: MessageSchema
	}),
	v.check(
		(input) => Boolean(input.contactType) === Boolean(input.contactInfo),
		'Contact type and contact info must both be provided or both left blank'
	)
);

const SubmissionImageSchema = v.pipe(
    v.file('Please select an image file.'),
    v.mimeType(['image/jpeg', 'image/png'], 'Please select a JPEG or PNG file.'),
    v.maxSize(1024 * 1024 * 10, 'Please select a file smaller than 10 MB.')
);

/**
 * Public query: retrieves ONLY APPROVED submissions for the travel album.
 * Never returns pending, rejected, withdrawn entries, contact info, or edit tokens.
 */
export const listApprovedSubmissions = query(async () => {
	const approved = await getStore().getSubmissions(SubmissionStatus.APPROVED);
	return approved.map((s) => ({
		id: s.id,
		submittedAt: s.submittedAt,
		author: s.data.user.name || 'Anonymous Miofa',
		country: s.data.user.country || 'Global',
		photoUrl: `/assets/${s.data.photo}`,
		avatarUrl: s.data.user.profilePic ? `/assets/${s.data.user.profilePic}` : undefined,
		message: s.data.message
	}));
});

async function createAsset(file: File): Promise<string> {
    return await getAssetStore().writeAsset({
        metadata: {
            mediaType: file.type,
            size: file.size,
            originalFilename: file.name
        },
        data: file
    });
}

/**
 * Public form: creates a new submission with validated image assets in an atomic transaction.
 */
export const newSubmission = form(
	v.intersect([
		SubmissionFieldsSchema,
		v.object({
			photo: SubmissionImageSchema,
			profilePic: v.optional(SubmissionImageSchema)
		})
	]),
	async (input) => {
		try {
			const photoAsset = await createAsset(input.photo);
            const profilePicAsset = input.profilePic ? await createAsset(input.profilePic) : undefined;

			const [id, token] = await getStore().addSubmission({
				user: {
					name: input.displayName,
                    profilePic: profilePicAsset,
					country: input.country,
					contact:
						input.contactType && input.contactInfo
							? { type: input.contactType, info: input.contactInfo }
							: undefined
				},
				message: input.message,
				photo: photoAsset
			});

			return {
				success: true as const,
				id,
				editToken: encodeEditToken(id, token)
			};
		} catch (err) {
			console.error('Submission creation failed:', err);
			return { success: false as const, error: 'Failed to save submission.' };
		}
	}
);

/**
 * Public form: looks up a fan's own submission using their edit token.
 * Rate-limited; never returns the edit token or exposes unapproved assets.
 */
export const lookupSubmission = form(
	v.object({
		editToken: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(200))
	}),
	async ({ editToken }) => {
		if (!checkTokenAttemptRateLimit(getRateLimitKey('lookup'))) {
			return { success: false as const, error: 'Too many attempts. Please wait a minute.' };
		}
		try {
			const [ id, token ] = decodeEditToken(editToken);
			const sub = await getStore().getSubmission(id, token);
			if (!sub) {
				return { success: false as const, error: 'Invalid edit token.' };
			}
			return {
				success: true as const,
				submission: {
					id: sub.id,
					status: sub.status,
					displayName: sub.data.user.name || '',
					country: sub.data.user.country || '',
					contactType: sub.data.user.contact?.type || '',
					contactInfo: sub.data.user.contact?.info || '',
					message: sub.data.message,
					photoUrl:
						sub.status === SubmissionStatus.APPROVED ? `/assets/${sub.data.photo}` : undefined,
					submittedAt: sub.submittedAt.toISOString(),
					updatedAt: sub.updatedAt.toISOString()
				}
			};
		} catch {
			return { success: false as const, error: 'Invalid edit token.' };
		}
	}
);

/**
 * Public form: edits an existing submission using its edit token and resets status to PENDING.
 */
export const editSubmission = form(
	v.intersect([
		SubmissionFieldsSchema,
		v.object({
			editToken: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(200)),
			photo: v.optional(SubmissionImageSchema),
			profilePic: v.optional(SubmissionImageSchema)
		})
	]),
	async (input) => {
		if (!checkTokenAttemptRateLimit(getRateLimitKey('edit'))) {
			return { success: false as const, error: 'Too many attempts. Please wait a minute.' };
		}
		try {
			const [id, token] = decodeEditToken(input.editToken);

            const submission = await getStore().getSubmission(id, token);
			if (!submission) {
				return { success: false as const, error: 'Invalid edit token.' };
			}

			const photoAsset = input.photo ? await createAsset(input.photo) : submission.data.photo;
			const profilePicAsset = input.profilePic ? await createAsset(input.profilePic) : submission.data.user.profilePic;

			await getStore().editSubmission(id, token, {
				user: {
					name: input.displayName,
                    profilePic: profilePicAsset,
					country: input.country,
					contact:
						input.contactType && input.contactInfo
							? { type: input.contactType, info: input.contactInfo }
							: undefined
				},
				message: input.message,
				photo: photoAsset
			});

			return { success: true as const, message: 'Submission updated and queued for review.' };
		} catch (err) {
			if (
				err instanceof InvalidEncodedToken ||
				err instanceof InvalidSubmissionId ||
				err instanceof InvalidSubmissionToken
			) {
				return { success: false as const, error: 'Invalid edit token.' };
			}
			console.error('Submission edit failed:', err);
			return { success: false as const, error: 'Failed to update submission.' };
		}
	}
);
