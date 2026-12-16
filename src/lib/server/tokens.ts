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
