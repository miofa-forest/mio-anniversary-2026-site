import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
	ContactType,
	InvalidSubmissionToken,
	SubmissionStatus,
	TestSubmissionStore
} from '$lib/submissions';
import {
	detectImageSignature,
	ImageValidationError,
	MAX_UPLOAD_FILE_BYTES,
	validateAndNormalizeImage
} from '$lib/server/imageUpload';

async function makeValidPngFile(name = 'photo.png'): Promise<File> {
	const buf = await sharp({
		create: {
			width: 32,
			height: 24,
			channels: 3,
			background: { r: 201, g: 42, b: 66 }
		}
	})
		.png()
		.toBuffer();

	return new File([new Uint8Array(buf)], name, { type: 'image/png' });
}

describe('Phase 2: Upload Validation & Image Normalization', () => {
	it('accepts and re-encodes a valid PNG into WebP', async () => {
		const file = await makeValidPngFile();
		const result = await validateAndNormalizeImage(file);
		expect(result.mimeType).toBe('image/webp');
		expect(detectImageSignature(result.data)).toBe('image/webp');
	});

	it('rejects files exceeding 5 MB before decoding', async () => {
		const oversized = new File([new Uint8Array(MAX_UPLOAD_FILE_BYTES + 1)], 'huge.png', {
			type: 'image/png'
		});
		await expect(validateAndNormalizeImage(oversized)).rejects.toThrow(ImageValidationError);
	});

	it('rejects disallowed MIME types', async () => {
		const gif = new File([new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])], 'anim.gif', {
			type: 'image/gif'
		});
		await expect(validateAndNormalizeImage(gif)).rejects.toThrow(ImageValidationError);
	});

	it('rejects spoofed MIME type with invalid magic bytes', async () => {
		const fakeJpeg = new File([Buffer.from('not actually an image payload')], 'evil.jpg', {
			type: 'image/jpeg'
		});
		await expect(validateAndNormalizeImage(fakeJpeg)).rejects.toThrow(ImageValidationError);
	});

	it('rejects malformed image bytes even with a valid magic-byte header', async () => {
		const corruptPng = new File(
			[Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00])],
			'corrupt.png',
			{ type: 'image/png' }
		);
		await expect(validateAndNormalizeImage(corruptPng)).rejects.toThrow(ImageValidationError);
	});
});

describe('Phase 2: Store Asset Visibility, Edits, Withdrawal & Cleanup', () => {
	it('enforces public asset visibility across submission states and shared references', async () => {
		const store = new TestSubmissionStore();
		const [id, token] = await store.addSubmissionWithAssets({
			user: {
				name: 'Miofa',
				country: 'Japan',
				contact: { type: ContactType.TWITTER, info: '@miofa' }
			},
			message: 'Happy 8th!',
			photoAsset: { mimeType: 'image/webp', data: Buffer.from('photo-bytes') },
			profilePicAsset: { mimeType: 'image/webp', data: Buffer.from('avatar-bytes') }
		});

		const created = await store.getSubmission(id);
		expect(created).toBeDefined();
		const photoId = created!.data.photo;
		const avatarId = created!.data.user.profilePic!;

		// Pending: hidden from public, visible to moderator
		expect(await store.getPublicAsset(photoId)).toBeUndefined();
		expect(await store.getPublicAsset(avatarId)).toBeUndefined();
		expect(await store.getAssetForModerator(photoId)).toBeDefined();

		// Approved: both photo and avatar become public
		await store.updateStatus(id, SubmissionStatus.APPROVED);
		expect(await store.getPublicAsset(photoId)).toBeDefined();
		expect(await store.getPublicAsset(avatarId)).toBeDefined();

		// Edit with invalid token preserves original status & assets
		await expect(
			store.editSubmissionWithAssets(id, 'wrong-token', {
				user: { name: 'Hacker' },
				message: 'Tampered',
				photoAsset: { mimeType: 'image/webp', data: Buffer.from('new-bytes') }
			})
		).rejects.toThrow(InvalidSubmissionToken);

		const stillApproved = await store.getSubmission(id);
		expect(stillApproved?.status).toBe(SubmissionStatus.APPROVED);
		expect(stillApproved?.data.photo).toBe(photoId);

		// Valid edit resets status back to PENDING and cleans up old photo asset
		await store.editSubmissionWithAssets(id, token, {
			user: { name: 'Miofa Edited' },
			message: 'Updated message',
			photoAsset: { mimeType: 'image/webp', data: Buffer.from('updated-photo') }
		});
		const edited = await store.getSubmission(id);
		expect(edited?.status).toBe(SubmissionStatus.PENDING);
		expect(edited?.data.photo).not.toBe(photoId);
		expect(await store.getAssetForModerator(photoId)).toBeUndefined();

		// Approve again, then withdraw: hidden from public, record retained
		await store.updateStatus(id, SubmissionStatus.APPROVED);
		await store.withdrawSubmission(id, token);
		const withdrawn = await store.getSubmission(id);
		expect(withdrawn?.status).toBe(SubmissionStatus.WITHDRAWN);
		expect(await store.getPublicAsset(edited!.data.photo)).toBeUndefined();

		// Moderator delete removes submission and unreferenced assets
		await store.deleteSubmission(id);
		expect(await store.getSubmission(id)).toBeUndefined();
		expect(await store.getAssetForModerator(edited!.data.photo)).toBeUndefined();
		expect(await store.getAssetForModerator(avatarId)).toBeUndefined();
	});
});
