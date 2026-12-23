import { error, redirect, type Handle } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { getAuth } from '$lib/server/auth';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { building } from '$app/env';
import { Role } from '$lib/auth';

const authenticationHandle: Handle = async ({ event, resolve }) => {
	const auth = getAuth();

	// Load session into locals
	event.locals.session = await auth.api.getSession({
		headers: event.request.headers
	});

	return svelteKitHandler({ event, resolve, auth, building });
};

const authorizationHandle: Handle = async ({ event, resolve }) => {
	// All routes under /moderator require moderator login
	if (event.url.pathname.startsWith('/moderator')) {
		const session = event.locals.session;
		if (!session) {
			// Redirect to the signin page if not authenticated
			const returnTo = encodeURIComponent(event.url.pathname + event.url.search);
			redirect(303, `/auth/signin?callbackUrl=${returnTo}`);
		}
		if (!session.user.roles.includes(Role.MODERATOR)) {
			error(403, 'Forbidden: You do not have permission to access this page.');
		}
	}

	// If the request is still here, just proceed as normally
	return resolve(event);
};

// First handle authentication, then authorization
export const handle: Handle = sequence(authenticationHandle, authorizationHandle);
