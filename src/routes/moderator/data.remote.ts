import { query } from '$app/server';
import { requireModerator } from '$lib/auth';
import { getStore } from '$lib/submissions';

/**
 * Retrieves the currently stored submissions.
 */
export const listSubmissions = query(async () => {
	await requireModerator();
	return await getStore().getSubmissions();
});
