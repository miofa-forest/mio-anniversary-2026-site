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

const DB_UNAVAILABLE_SQLSTATES = new Set([
	'53300', // too_many_connections
	'53400', // configuration_limit_exceeded
	'57P01', // admin_shutdown
	'57P02', // crash_shutdown
	'57P03' // cannot_connect_now
]);

function isDatabaseUnavailableError(
	err: unknown,
	visited = new Set<unknown>(),
	depth = 0
): boolean {
	if (depth > 5 || !err || typeof err !== 'object' || visited.has(err)) {
		return false;
	}
	visited.add(err);

	const record = err as { code?: unknown; cause?: unknown; errors?: unknown };
	if (typeof record.code === 'string') {
		if (
			DB_UNAVAILABLE_CODES.has(record.code) ||
			DB_UNAVAILABLE_SQLSTATES.has(record.code) ||
			record.code.startsWith('08')
		) {
			return true;
		}
	}

	if (isDatabaseUnavailableError(record.cause, visited, depth + 1)) {
		return true;
	}

	if (Array.isArray(record.errors)) {
		for (const nested of record.errors) {
			if (isDatabaseUnavailableError(nested, visited, depth + 1)) {
				return true;
			}
		}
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
