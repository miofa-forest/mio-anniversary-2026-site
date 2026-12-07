import { createHash, randomBytes } from 'node:crypto';

/**
 * Generates a 32-byte cryptographically secure random edit token secret encoded as Base64URL.
 */
export function generateEditTokenSecret(): string {
	return randomBytes(32).toString('base64url');
}

/**
 * Computes the fixed-length SHA-256 hex digest of an edit token secret.
 */
export function hashEditToken(secret: string): string {
	return createHash('sha256').update(secret, 'utf8').digest('hex');
}

/**
 * Encodes the edit token to give to the user.
 */
export function encodeEditToken(id: string, token: string): string {
	const encoded = `${id}:${token}`;
	return Buffer.from(encoded, 'utf-8').toString('base64url');
}

/**
 * Error thrown if a token cannot be decoded.
 */
export class InvalidEncodedToken extends Error {
	constructor(message: string, cause?: Error) {
		super(message, { cause });
	}
}

/**
 * Decodes the edit token received from the user.
 */
export function decodeEditToken(editToken: string): readonly [id: string, token: string] {
	try {
		const decoded = Buffer.from(editToken, 'base64url').toString('utf-8');
		const sep = decoded.indexOf(':');
		if (sep <= 0 || sep === decoded.length - 1) {
			throw new InvalidEncodedToken('Malformed edit token');
		}
		const id = decoded.slice(0, sep);
		const token = decoded.slice(sep + 1);
		if (!id || !token) {
			throw new InvalidEncodedToken('Missing submission ID or auth token');
		}
		return [id, token];
	} catch (error) {
		if (error instanceof InvalidEncodedToken) {
			throw error;
		}
		if (error instanceof Error) {
			throw new InvalidEncodedToken(error.message, error);
		}
		throw new InvalidEncodedToken('Unknown token error');
	}
}

const MAX_ATTEMPTS_PER_WINDOW = 10;
const WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 5_000;
const PRUNE_INTERVAL_MS = 60_000;
const attemptTracker = new Map<string, { count: number; resetAt: number }>();
let lastPruneAt = 0;

function pruneRateLimitTracker(now: number): void {
	if (
		now >= lastPruneAt &&
		now - lastPruneAt < PRUNE_INTERVAL_MS &&
		attemptTracker.size < MAX_TRACKED_KEYS
	) {
		return;
	}
	lastPruneAt = now;
	for (const [trackedKey, entry] of attemptTracker) {
		if (now > entry.resetAt) {
			attemptTracker.delete(trackedKey);
		}
	}
	while (attemptTracker.size >= MAX_TRACKED_KEYS) {
		const oldestKey = attemptTracker.keys().next().value;
		if (oldestKey === undefined) break;
		attemptTracker.delete(oldestKey);
	}
}

/**
 * Simple bounded in-memory rate limiter for token and staff auth attempts.
 * Prunes expired entries periodically and caps total tracked keys to prevent unbounded growth.
 * Returns true if the attempt is allowed, false if rate-limited.
 */
export function checkTokenAttemptRateLimit(key: string): boolean {
	const now = Date.now();
	pruneRateLimitTracker(now);

	const entry = attemptTracker.get(key);
	if (!entry || now > entry.resetAt) {
		attemptTracker.set(key, { count: 1, resetAt: now + WINDOW_MS });
		return true;
	}
	if (entry.count >= MAX_ATTEMPTS_PER_WINDOW) {
		return false;
	}
	entry.count += 1;
	return true;
}

/** Test-only inspection helper for current tracked key count. */
export function getTrackedRateLimitKeyCount(): number {
	return attemptTracker.size;
}
