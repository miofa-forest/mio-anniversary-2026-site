import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { form, getRequestEvent, query } from '$app/server';
import {
	getStore,
	InvalidSubmissionId,
	SubmissionStatus
} from '$lib/submissions';

function requireModerator(): void {
	// TODO
}

/**
 * Moderator-only query: retrieves all submissions regardless of status.
 */
export const listSubmissions = query(async () => {
	requireModerator();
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
		requireModerator();
		try {
			await getStore().setStatus(id, status);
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
		requireModerator();
		const deleted = await getStore().deleteSubmission(id);
		if (!deleted) {
			return { success: false as const, error: 'Submission not found.' };
		}
		return { success: true as const };
	}
);
