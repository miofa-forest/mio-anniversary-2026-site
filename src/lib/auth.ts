import { createAuthClient } from 'better-auth/svelte';

/**
 * Application roles that a user may have.
 */
export enum Role {
	/** A moderator */
	MODERATOR
}

export const authClient = createAuthClient();
