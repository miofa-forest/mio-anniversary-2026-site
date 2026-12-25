import { createAuthClient } from 'better-auth/svelte';

/**
 * Application roles that a user may have.
 */
export enum Role {
	/** A moderator */
	MODERATOR
}

/** Client of the authentication system */
export const authClient = createAuthClient();
