import { error, redirect, type Handle } from '@sveltejs/kit';
import { handle as authenticationHandle } from './auth';
import { sequence } from '@sveltejs/kit/hooks';

const authorizationHandle: Handle = async ({ event, resolve }) => {
	// All routes under /moderator require moderator login
	if (event.url.pathname.startsWith('/moderator')) {
		const session = await event.locals.auth();
		if (!session) {
			// Redirect to the signin page if not authenticated
			const returnTo = encodeURIComponent(event.url.pathname + event.url.search);
			redirect(303, `/auth/signin?callbackUrl=${returnTo}`);
		}
		if (!session.user.isModerator) {
			error(403, 'Forbidden: You do not have permission to access this page.');
		}
	}

	// If the request is still here, just proceed as normally
	return resolve(event);
};

// First handle authentication, then authorization
export const handle: Handle = sequence(authenticationHandle, authorizationHandle);
