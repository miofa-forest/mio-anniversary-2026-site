import * as v from 'valibot';
import type { RequestHandler } from './$types';
import { getStore } from '$lib/submissions';
import { isModeratorAuthenticated } from '$lib/server/auth';

const UuidSchema = v.pipe(v.string(), v.uuid());

const DB_UNAVAILABLE_CODES = new Set([
	'ECONNREFUSED',
	'ECONNRESET',
	'ETIMEDOUT',
	'ENOTFOUND',
	'EHOSTUNREACH',
	'EPIPE',
	'CONNECT_TIMEOUT',
	'CONNECTION_ENDED',
	'CONNECTION_CLOSED',
	'CONNECTION_DESTROYED'
]);

function isDatabaseUnavailableError(err: unknown): boolean {
	let current: unknown = err;
	for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
		const record = current as { name?: unknown; code?: unknown; cause?: unknown };
		if (record.name === 'DrizzleQueryError' || record.name === 'PostgresError') {
			return true;
		}
		if (typeof record.code === 'string') {
			if (
				DB_UNAVAILABLE_CODES.has(record.code) ||
				record.code.startsWith('08') ||
				record.code.startsWith('57')
			) {
				return true;
			}
		}
		current = record.cause;
	}
	return false;
}

export const GET: RequestHandler = async (event) => {
	const parsed = v.safeParse(UuidSchema, event.params.assetId);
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
		if (isDatabaseUnavailableError(err)) {
			console.error('Asset lookup failed (database unavailable):', err);
			return new Response('Service unavailable', {
				status: 503,
				headers: {
					'Cache-Control': 'private, no-store',
					'X-Content-Type-Options': 'nosniff'
				}
			});
		}

		console.error('Unexpected error during asset lookup:', err);
		return new Response('Internal server error', {
			status: 500,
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
