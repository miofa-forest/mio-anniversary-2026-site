import * as v from 'valibot';
import { form, query } from '$app/server';
import { getStore, InvalidSubmissionId, InvalidSubmissionToken } from '$lib/submissions';

/**
 * Encodes the edit token to give to the user.
 *
 * @param id The submission ID
 * @param token The auth token
 * @returns The edit token
 */
function encodeEditToken(id: string, token: string): string {
	const encoded = `${id}:${token}`;
	return new TextEncoder().encode(encoded).toBase64({ alphabet: 'base64url', omitPadding: true });
}

/**
 * Error thrown if a token cannot be decoded.
 */
class InvalidEncodedToken extends Error {
	constructor(message: string, cause?: Error) {
		super(message, {
			cause: cause
		});
	}
}

/**
 * Decodes the edit token received from the user.
 *
 * @param editToken The edit token
 * @returns The submission ID and auth token
 * @throws {InvalidEncodedToken} If the token is invalid
 */
function decodeEditToken(editToken: string): readonly [id: string, token: string] {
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

/**
 * Retrieves the currently stored submissions.
 */
export const listSubmissions = query(async () => {
	return (await getStore().getSubmissions()).map((s) => ({
		id: s.id,
		data: s.data
	}));
});

const messageInput = v.pipe(v.string(), v.nonEmpty());

/**
 * Adds a new submission.
 */
export const newSubmission = form(
	v.object({
		message: messageInput
	}),
	async ({ message }) => {
		const [id, token] = await getStore().addSubmission({
			user: {},
			message: message,
			photo: crypto.randomUUID()
		});
		return {
			editToken: encodeEditToken(id, token)
		};
	}
);

export const editSubmission = form(
	v.object({
		editToken: v.pipe(v.string(), v.nonEmpty(), v.maxLength(100)),
		message: messageInput
	}),
	async ({ message, editToken }) => {
		try {
			const [id, token] = decodeEditToken(editToken);
			await getStore().editSubmission(id, token, {
				user: {},
				message: message,
				photo: crypto.randomUUID()
			});
		} catch (error) {
			if (
				error instanceof InvalidEncodedToken ||
				error instanceof InvalidSubmissionId ||
				error instanceof InvalidSubmissionToken
			) {
				console.log(error);
				return 'Invalid edit token';
			} else {
				console.log(error);
				return 'An error ocurred';
			}
		}
		return 'Submission edited';
	}
);
