import { isPowerOfTwo } from '$lib/utils';

const TOKEN_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
if (!isPowerOfTwo(TOKEN_CHARSET.length)) {
	// The charset length must be a power of 2 to avoid bias from the modulo
	// i.e. every possible character must map to an equal amount of possible generated
	// numbers to keep the probability distribution even
	throw Error('Token charset length is not a power of 2');
}

/**
 * Securely generates a new token.
 *
 * @param length The length of the token
 * @returns The generated token
 */
export function generateToken(length: number): string {
	const randomValues = new Uint8Array(length);
	// Generate random values
	crypto.getRandomValues(randomValues);
	// Map each value to a character
	const characters = randomValues.map((v) => TOKEN_CHARSET.charCodeAt(v % TOKEN_CHARSET.length));
	// Merge into a string
	return String.fromCharCode(...characters);
}

/**
 * Encodes the edit token to give to the user.
 */
export function encodeEditToken(id: string, token: string): string {
	const encoded = `${id}:${token}`;
	return new TextEncoder().encode(encoded).toBase64({ alphabet: 'base64url', omitPadding: true });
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
 *
 * @param editToken The edit token
 * @returns The submission ID and auth token
 * @throws {InvalidEncodedToken} If the token is invalid
 */
export function decodeEditToken(editToken: string): readonly [id: string, token: string] {
	try {
		const bytes = Uint8Array.fromBase64(editToken, { alphabet: 'base64url' });
		const encoded = new TextDecoder().decode(bytes);
		const [id, token] = encoded.split(':', 2);

		if (!id) {
			throw new InvalidEncodedToken('Missing submission ID');
		}
		if (!token) {
			throw new InvalidEncodedToken('Missing auth token');
		}

		return [id, token];
	} catch (error) {
		if (error instanceof InvalidEncodedToken) {
			throw error;
		}
		if (error instanceof Error) {
			throw new InvalidEncodedToken(error.message, error);
		}
		throw new InvalidEncodedToken('Unknown error');
	}
}
