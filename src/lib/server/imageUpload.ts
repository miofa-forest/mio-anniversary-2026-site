import sharp from 'sharp';
import type { AssetUploadInput } from '$lib/submissions';

/** Maximum raw uploaded image file size (5 MiB). */
export const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024;

/** Maximum allowed image width or height in pixels before resizing. */
export const MAX_IMAGE_DIMENSION = 6000;

/** Maximum total decoded pixel count (25 megapixels) to prevent decompression bombs. */
export const MAX_IMAGE_PIXELS = 25_000_000;

/** Output dimension cap after normalization/re-encoding. */
export const NORMALIZED_MAX_DIMENSION = 1600;

/** Explicit allowlist of accepted input MIME types. */
export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export class ImageValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ImageValidationError';
	}
}

/**
 * Inspects leading magic bytes to verify the actual binary image format.
 */
export function detectImageSignature(
	buffer: Buffer
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
	if (buffer.length < 12) return null;

	// JPEG: FF D8 FF
	if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
		return 'image/jpeg';
	}

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if (
		buffer[0] === 0x89 &&
		buffer[1] === 0x50 &&
		buffer[2] === 0x4e &&
		buffer[3] === 0x47 &&
		buffer[4] === 0x0d &&
		buffer[5] === 0x0a &&
		buffer[6] === 0x1a &&
		buffer[7] === 0x0a
	) {
		return 'image/png';
	}

	// WebP: "RIFF" .... "WEBP"
	if (
		buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
		buffer.subarray(8, 12).toString('ascii') === 'WEBP'
	) {
		return 'image/webp';
	}

	return null;
}

/**
 * Validates and re-encodes an uploaded image file into a sanitized WebP buffer.
 *
 * Security checks performed in order:
 * 1. Check `file.size` against `MAX_UPLOAD_FILE_BYTES` before reading into memory.
 * 2. Check declared MIME type against `ALLOWED_IMAGE_MIME_TYPES`.
 * 3. Verify binary magic-byte signature matches an allowed format.
 * 4. Decode with `sharp` under `MAX_IMAGE_PIXELS` and check dimensions <= `MAX_IMAGE_DIMENSION`.
 * 5. Re-encode to WebP (stripping metadata and normalizing orientation/dimensions).
 */
export async function validateAndNormalizeImage(
	file: File,
	options?: { maxOutputDimension?: number }
): Promise<AssetUploadInput> {
	if (!(file instanceof File) || file.size <= 0) {
		throw new ImageValidationError('Uploaded image file is empty.');
	}

	if (file.size > MAX_UPLOAD_FILE_BYTES) {
		throw new ImageValidationError('Image exceeds the 5 MB maximum upload size.');
	}

	if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
		throw new ImageValidationError(
			'Unsupported image type. Please upload a JPEG, PNG, or WebP file.'
		);
	}

	const rawBuffer = Buffer.from(await file.arrayBuffer());
	if (rawBuffer.length > MAX_UPLOAD_FILE_BYTES) {
		throw new ImageValidationError('Image exceeds the 5 MB maximum upload size.');
	}

	const detectedMime = detectImageSignature(rawBuffer);
	if (!detectedMime) {
		throw new ImageValidationError('Invalid or corrupted image file signature.');
	}

	const maxOut = options?.maxOutputDimension ?? NORMALIZED_MAX_DIMENSION;

	try {
		const instance = sharp(rawBuffer, {
			limitInputPixels: MAX_IMAGE_PIXELS,
			failOn: 'error'
		});
		const metadata = await instance.metadata();

		if (!metadata.width || !metadata.height) {
			throw new ImageValidationError('Could not read valid image dimensions.');
		}

		if (metadata.width > MAX_IMAGE_DIMENSION || metadata.height > MAX_IMAGE_DIMENSION) {
			throw new ImageValidationError(`Image dimensions exceed the ${MAX_IMAGE_DIMENSION}px limit.`);
		}

		if (metadata.width * metadata.height > MAX_IMAGE_PIXELS) {
			throw new ImageValidationError('Image pixel count exceeds the maximum allowed limit.');
		}

		const normalizedBuffer = await instance
			.rotate()
			.resize(maxOut, maxOut, { fit: 'inside', withoutEnlargement: true })
			.webp({ quality: 84 })
			.toBuffer();

		return {
			mimeType: 'image/webp',
			data: normalizedBuffer
		};
	} catch (err) {
		if (err instanceof ImageValidationError) {
			throw err;
		}
		throw new ImageValidationError('Image could not be decoded as a valid JPEG, PNG, or WebP.');
	}
}
