import { env } from '$env/dynamic/private';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';

export const MODERATOR_COOKIE_NAME = 'mod_session';
export const FAN_COOKIE_NAME = 'fan_session';

const MIN_SESSION_SECRET_LENGTH = 32;

export interface StaffUser {
	username: string;
	role: 'admin' | 'moderator';
}

export class AuthConfigurationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'AuthConfigurationError';
	}
}

/**
 * Returns a dictionary of explicitly configured staff accounts `{ [username]: password }`.
 * Fails closed (`{}`) when neither `STAFF_ACCOUNTS`, `STAFF_PASSWORD`, nor `MODERATOR_KEY` is set.
 */
export function getStaffAccounts(): Record<string, string> {
	if (env.STAFF_ACCOUNTS) {
		try {
			const parsed = JSON.parse(env.STAFF_ACCOUNTS);
			if (typeof parsed === 'object' && parsed !== null) {
				const map: Record<string, string> = {};
				for (const [k, v] of Object.entries(parsed)) {
					const normalizedKey = k.trim().toLowerCase();
					if (normalizedKey && typeof v === 'string' && v.trim().length > 0) {
						map[normalizedKey] = v;
					}
				}
				return map;
			}
		} catch {
			return {};
		}
	}

	const configuredPass = env.STAFF_PASSWORD?.trim() || env.MODERATOR_KEY?.trim();
	if (!configuredPass) {
		return {};
	}

	return {
		admin: configuredPass
	};
}

/**
 * Returns the configured HMAC signing secret for session cookies, or `null` if missing/too short.
 * Never falls back to staff passwords or hardcoded defaults.
 */
export function getSessionSecret(): string | null {
	const secret = env.SESSION_SECRET?.trim();
	if (!secret || secret.length < MIN_SESSION_SECRET_LENGTH) {
		return null;
	}
	return secret;
}

/**
 * Returns whether moderator authentication is properly configured on the server.
 */
export function isStaffAuthConfigured(): boolean {
	return Object.keys(getStaffAccounts()).length > 0 && getSessionSecret() !== null;
}

function getApiModeratorKey(): string | null {
	const key = env.MODERATOR_KEY?.trim() || env.STAFF_PASSWORD?.trim();
	return key && key.length > 0 ? key : null;
}

/**
 * Verifies staff username & password against explicitly registered staff accounts.
 */
export function verifyStaffCredentials(username: string, password: string): StaffUser | null {
	if (!password) {
		return null;
	}

	const accounts = getStaffAccounts();
	const normalizedUser = (username || 'admin').trim().toLowerCase();
	const expectedPassword = accounts[normalizedUser];

	if (!expectedPassword) {
		return null;
	}

	const bufA = Buffer.from(password);
	const bufB = Buffer.from(expectedPassword);

	if (bufA.length === bufB.length && timingSafeEqual(bufA, bufB)) {
		return {
			username: normalizedUser,
			role: normalizedUser === 'admin' ? 'admin' : 'moderator'
		};
	}

	return null;
}

/**
 * Generates an HMAC-signed session token containing the staff username.
 */
export function createSessionToken(username: string): string {
	const secret = getSessionSecret();
	if (!secret) {
		throw new AuthConfigurationError('SESSION_SECRET is not configured');
	}

	const timestamp = Date.now();
	const payload = Buffer.from(JSON.stringify({ u: username, t: timestamp })).toString('base64url');
	const hmac = createHmac('sha256', secret);
	hmac.update(`staff_auth_${payload}`);
	const signature = hmac.digest('base64url');
	return `${payload}.${signature}`;
}

/**
 * Validates the HMAC signature and timestamp of a session token.
 * Returns the decoded staff user if valid, or null (fails closed if `SESSION_SECRET` is unset).
 */
export function verifySessionToken(token: string): StaffUser | null {
	const secret = getSessionSecret();
	if (!secret || !token || !token.includes('.')) return null;

	const [payload, signature] = token.split('.');
	if (!payload || !signature) return null;

	const hmac = createHmac('sha256', secret);
	hmac.update(`staff_auth_${payload}`);
	const expectedSignature = hmac.digest('base64url');

	try {
		const sigBuf = Buffer.from(signature, 'utf-8');
		const expectedBuf = Buffer.from(expectedSignature, 'utf-8');
		if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
			return null;
		}

		const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
		if (!decoded || typeof decoded.u !== 'string' || typeof decoded.t !== 'number') {
			return null;
		}

		// Valid for up to 7 days
		const age = Date.now() - decoded.t;
		if (isNaN(age) || age < 0 || age > 7 * 24 * 60 * 60 * 1000) {
			return null;
		}

		const accounts = getStaffAccounts();
		if (!Object.hasOwn(accounts, decoded.u)) {
			return null;
		}

		return {
			username: decoded.u,
			role: decoded.u === 'admin' ? 'admin' : 'moderator'
		};
	} catch {
		return null;
	}
}

/**
 * Returns the authenticated staff session if present, or null.
 */
export function getStaffSession(event: RequestEvent): StaffUser | null {
	// 1. Direct header check (only if an explicit server key is configured)
	const headerKey = event.request.headers.get('x-moderator-key');
	const configuredKey = getApiModeratorKey();
	if (headerKey && configuredKey) {
		const bufA = Buffer.from(headerKey);
		const bufB = Buffer.from(configuredKey);
		if (bufA.length === bufB.length && timingSafeEqual(bufA, bufB)) {
			return { username: 'api-admin', role: 'admin' };
		}
	}

	// 2. Cookie check
	const cookieToken = event.cookies.get(MODERATOR_COOKIE_NAME);
	if (cookieToken) {
		return verifySessionToken(cookieToken);
	}

	return null;
}

/**
 * Checks whether an incoming request is authorized as a moderator.
 */
export function isModeratorAuthenticated(event: RequestEvent): boolean {
	return getStaffSession(event) !== null;
}

/**
 * Creates an HMAC-signed session token for a fan managing their submission.
 */
export function createFanToken(submissionId: string, username: string): string {
	const secret = getSessionSecret();
	if (!secret) {
		throw new AuthConfigurationError('SESSION_SECRET is not configured');
	}

	const timestamp = Date.now();
	const payload = Buffer.from(
		JSON.stringify({ sid: submissionId, u: username, t: timestamp })
	).toString('base64url');
	const hmac = createHmac('sha256', secret);
	hmac.update(`fan_auth_${payload}`);
	const signature = hmac.digest('base64url');
	return `${payload}.${signature}`;
}

/**
 * Validates a fan session token and returns the decoded submissionId and username.
 */
export function verifyFanToken(token: string): { submissionId: string; username: string } | null {
	const secret = getSessionSecret();
	if (!secret || !token || !token.includes('.')) return null;

	const [payload, signature] = token.split('.');
	if (!payload || !signature) return null;

	const hmac = createHmac('sha256', secret);
	hmac.update(`fan_auth_${payload}`);
	const expectedSignature = hmac.digest('base64url');

	try {
		const sigBuf = Buffer.from(signature, 'utf-8');
		const expectedBuf = Buffer.from(expectedSignature, 'utf-8');
		if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
			return null;
		}

		const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
		if (!decoded || typeof decoded.sid !== 'string' || typeof decoded.u !== 'string') {
			return null;
		}

		// Valid for 30 days
		const age = Date.now() - decoded.t;
		if (isNaN(age) || age < 0 || age > 30 * 24 * 60 * 60 * 1000) {
			return null;
		}

		return {
			submissionId: decoded.sid,
			username: decoded.u
		};
	} catch {
		return null;
	}
}

/**
 * Extracts the authenticated fan submission session from cookies or headers.
 */
export function getFanSession(
	event: RequestEvent
): { submissionId: string; username: string } | null {
	const cookieToken = event.cookies.get(FAN_COOKIE_NAME);
	if (cookieToken) {
		return verifyFanToken(cookieToken);
	}
	return null;
}
