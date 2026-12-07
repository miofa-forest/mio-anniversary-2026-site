import type { Handle } from '@sveltejs/kit';

/** Maximum allowed request body size (10 MiB) for multipart form submissions. */
const MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024;

export const handle: Handle = async ({ event, resolve }) => {
	if (event.request.method === 'POST' || event.request.method === 'PATCH') {
		const contentLength = event.request.headers.get('content-length');
		if (contentLength) {
			const parsed = Number.parseInt(contentLength, 10);
			if (Number.isFinite(parsed) && parsed > MAX_REQUEST_BODY_BYTES) {
				return new Response('Payload too large (max 10 MB)', { status: 413 });
			}
		}
	}

	return resolve(event);
};
