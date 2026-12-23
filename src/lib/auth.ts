import { error } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { createAuthClient } from 'better-auth/svelte';

/**
 * Application roles that a user may have.
 */
export enum Role {
	/** A moderator */
	MODERATOR
}

export const authClient = createAuthClient();

/**
 * Validates that the user is currently logged in and is a moderator.
 *
 * Otherwise, fails the request with the appropriate error.
 *
 * @returns The user data
 */
export async function requireModerator() {
	const { locals } = getRequestEvent();
	const session = await locals.session;

	if (!session) {
		error(401, 'Unauthorized');
	}

	if (!session.user.roles.includes(Role.MODERATOR)) {
		error(403, 'Forbidden');
	}

	return session.user;
}
