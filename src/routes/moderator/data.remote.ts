import * as v from 'valibot';
import { query } from '$app/server';
import { requireModerator } from '$lib/auth';
import { getStore } from '$lib/submissions';
import { getLog } from '$lib/auditLog';

/**
 * Retrieves the currently stored submissions.
 */
export const listSubmissions = query(async () => {
	await requireModerator();
	return await getStore().getSubmissions();
});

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
