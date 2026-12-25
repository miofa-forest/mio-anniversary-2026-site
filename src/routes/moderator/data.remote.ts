import * as v from 'valibot';
import { form, query } from '$app/server';
import { requireModerator } from '$lib/server/auth';
import { getStore, InvalidSubmissionId, SubmissionStatus } from '$lib/submissions';
import { getLog } from '$lib/auditLog';
import { getStore as getAssetStore } from '$lib/assetStore';

const DEFAULT_ACTOR = '<UNKNOWN>';

/**
 * Moderator-only query: retrieves all submissions regardless of status.
 */
export const listSubmissions = query(async () => {
	await requireModerator();
	return await getStore().getSubmissions();
});

/**
 * Moderator-only form: updates a submission's moderation status.
 */
export const setSubmissionStatus = form(
	v.object({
		id: v.pipe(v.string(), v.uuid()),
		status: v.picklist([
			SubmissionStatus.PENDING,
			SubmissionStatus.APPROVED,
			SubmissionStatus.DENIED
		])
	}),
	async ({ id, status }) => {
		const { username } = await requireModerator();
		try {
			await getStore().setStatus(id, status);

			getLog().addEntry({
				actor: username ?? DEFAULT_ACTOR,
				eventType: 'SUBMISSION_STATUS_UPDATED',
				eventData: {
					submissionId: id,
					newStatus: status
				}
			});

			return { success: true as const };
		} catch (err) {
			if (err instanceof InvalidSubmissionId) {
				return { success: false as const, error: 'Submission not found.' };
			}
			throw err;
		}
	}
);

/**
 * Moderator-only form: permanently deletes a submission and cleans up unreferenced assets.
 */
export const deleteSubmission = form(
	v.object({
		id: v.pipe(v.string(), v.uuid())
	}),
	async ({ id }) => {
		const { username } = await requireModerator();

		const deleted = await getStore().deleteSubmission(id);
		if (!deleted) {
			return { success: false as const, error: 'Submission not found.' };
		}

		getLog().addEntry({
			actor: username ?? DEFAULT_ACTOR,
			eventType: 'SUBMISSION_DELETED',
			eventData: {
				submissionId: id
			}
		});

		// Clean up assets
		if (deleted.data.user.profilePic) {
			await getAssetStore().deleteAsset(deleted.data.user.profilePic);
		}
		await getAssetStore().deleteAsset(deleted.data.photo);

		return { success: true as const };
	}
);

/**
 * Retrieves a page of the audit log.
 */
export const getAuditLogPage = query(
	v.object({
		page: v.pipe(v.number(), v.integer(), v.minValue(0)),
		pageSize: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100))
	}),
	async ({ page, pageSize }) => {
		await requireModerator();
		return await getLog().getEntryPage({ page, pageSize });
	}
);
