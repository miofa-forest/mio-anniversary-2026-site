import * as v from 'valibot';
import type { RequestHandler } from './$types';
import { getStore } from '$lib/submissions';
import { isModeratorAuthenticated } from '$lib/server/auth';

const UuidSchema = v.pipe(v.string(), v.uuid());

export const GET: RequestHandler = async (event) => {
	const parsed = v.safeParse(UuidSchema, event.params.id);
	if (!parsed.success) {
		return new Response('Not found', {
			status: 404,
			headers: {
				'Cache-Control': 'private, no-store',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	}

	const assetId = parsed.output;
	const store = getStore();
	const isModerator = isModeratorAuthenticated(event);

	let asset;
	try {
		asset = isModerator
			? await store.getAssetForModerator(assetId)
			: await store.getPublicAsset(assetId);
	} catch (err) {
		console.error('Asset lookup failed:', err);
		return new Response('Service unavailable', {
			status: 503,
			headers: {
				'Cache-Control': 'private, no-store',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	}

	if (!asset) {
		return new Response('Not found', {
			status: 404,
			headers: {
				'Cache-Control': 'private, no-store',
				'X-Content-Type-Options': 'nosniff'
			}
		});
	}

	return new Response(new Uint8Array(asset.data), {
		status: 200,
		headers: {
			'Content-Type': asset.mimeType,
			'X-Content-Type-Options': 'nosniff',
			'Cache-Control': isModerator ? 'private, no-store' : 'public, max-age=300, must-revalidate'
		}
	});
};
