import * as v from 'valibot';
import { form, query } from '$app/server';
import {
	ContactType,
	getStore,
	InvalidSubmissionId,
	InvalidSubmissionToken,
	SubmissionStatus,
	type AssetUploadInput
} from '$lib/submissions';
import {
	ImageValidationError,
	NORMALIZED_MAX_DIMENSION,
	validateAndNormalizeImage
} from '$lib/server/imageUpload';

const AVATAR_MAX_DIMENSION = 400;

/**
 * Encodes the edit token to give to the user.
 *
 * @param id The submission ID
 * @param token The auth token
 * @returns The edit token
 */
export function encodeEditToken(id: string, token: string): string {
	const encoded = `${id}:${token}`;
	return Buffer.from(encoded, 'utf-8').toString('base64url');
}

/**
 * Error thrown if a token cannot be decoded.
 */
export class InvalidEncodedToken extends Error {
	constructor(message: string, cause?: Error) {
		super(message, { cause });
	}
}

/**
 * Decodes the edit token received from the user.
 *
 * @param editToken The edit token
 * @returns The submission ID and auth token
 * @throws {InvalidEncodedToken} If the token is invalid
 */
export function decodeEditToken(editToken: string): readonly [id: string, token: string] {
	try {
		const decoded = Buffer.from(editToken, 'base64url').toString('utf-8');
		const sep = decoded.indexOf(':');
		if (sep <= 0 || sep === decoded.length - 1) {
			throw new InvalidEncodedToken('Malformed edit token');
		}
		const id = decoded.slice(0, sep);
		const token = decoded.slice(sep + 1);
		if (!id || !token) {
			throw new InvalidEncodedToken('Missing submission ID or auth token');
		}
		return [id, token];
	} catch (error) {
		if (error instanceof InvalidEncodedToken) {
			throw error;
		}
		if (error instanceof Error) {
			throw new InvalidEncodedToken(error.message, error);
		}
		throw new InvalidEncodedToken('Unknown token error');
	}
}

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

/**
 * Public form: creates a new submission with validated image assets in an atomic transaction.
 */
export const newSubmission = form(
	v.intersect([
		SubmissionFieldsSchema,
		v.object({
			photo: v.file('Photo is required'),
			profilePic: v.optional(v.file())
		})
	]),
	async (input) => {
		try {
			const photoAsset = await validateAndNormalizeImage(input.photo, {
				maxOutputDimension: NORMALIZED_MAX_DIMENSION
			});

			let profilePicAsset: AssetUploadInput | undefined;
			if (input.profilePic && input.profilePic.size > 0) {
				profilePicAsset = await validateAndNormalizeImage(input.profilePic, {
					maxOutputDimension: AVATAR_MAX_DIMENSION
				});
			}

			const [id, token] = await getStore().addSubmissionWithAssets({
				user: {
					name: input.displayName,
					country: input.country,
					contact:
						input.contactType && input.contactInfo
							? { type: input.contactType, info: input.contactInfo }
							: undefined
				},
				message: input.message,
				photoAsset,
				profilePicAsset
			});

			return {
				success: true as const,
				id,
				editToken: encodeEditToken(id, token)
			};
		} catch (err) {
			if (err instanceof ImageValidationError) {
				return { success: false as const, error: err.message };
			}
			console.error('Submission creation failed:', err);
			return { success: false as const, error: 'Failed to save submission.' };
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
			photo: v.optional(v.file()),
			profilePic: v.optional(v.file())
		})
	]),
	async (input) => {
		try {
			const [id, token] = decodeEditToken(input.editToken);

			const photoAsset =
				input.photo && input.photo.size > 0
					? await validateAndNormalizeImage(input.photo, {
							maxOutputDimension: NORMALIZED_MAX_DIMENSION
						})
					: undefined;

			const profilePicAsset =
				input.profilePic && input.profilePic.size > 0
					? await validateAndNormalizeImage(input.profilePic, {
							maxOutputDimension: AVATAR_MAX_DIMENSION
						})
					: undefined;

			await getStore().editSubmissionWithAssets(id, token, {
				user: {
					name: input.displayName,
					country: input.country,
					contact:
						input.contactType && input.contactInfo
							? { type: input.contactType, info: input.contactInfo }
							: undefined
				},
				message: input.message,
				photoAsset,
				profilePicAsset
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
			if (err instanceof ImageValidationError) {
				return { success: false as const, error: err.message };
			}
			console.error('Submission edit failed:', err);
			return { success: false as const, error: 'Failed to update submission.' };
		}
	}
);

/**
 * Public form: withdraws a submission from public display while retaining the moderation record.
 */
export const withdrawSubmission = form(
	v.object({
		editToken: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(200))
	}),
	async ({ editToken }) => {
		try {
			const [id, token] = decodeEditToken(editToken);
			await getStore().withdrawSubmission(id, token);
			return { success: true as const, message: 'Submission withdrawn from publication.' };
		} catch (err) {
			if (
				err instanceof InvalidEncodedToken ||
				err instanceof InvalidSubmissionId ||
				err instanceof InvalidSubmissionToken
			) {
				return { success: false as const, error: 'Invalid edit token.' };
			}
			console.error('Submission withdrawal failed:', err);
			return { success: false as const, error: 'Failed to withdraw submission.' };
		}
	}
);
