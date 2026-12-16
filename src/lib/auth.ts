import { error } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';

/**
 * Validates that the user is currently logged in and is a moderator.
 *
 * Otherwise, fails the request with the appropriate error.
 *
 * @returns The user data
 */
export async function requireModerator() {
	const { locals } = getRequestEvent();
	const session = await locals.auth();

	if (!session) {
		error(401, 'Unauthorized');
	}

	if (!session.user.isModerator) {
		error(403, 'Forbidden');
	}

	return session.user;
}
