import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { count, eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgresSubmissionStore } from '$lib/postgres/submissions';
import { assetsTable, submissionsTable } from '$lib/postgres/schema';
import {
	ContactType,
	InvalidStatusTransition,
	InvalidSubmissionToken,
	SubmissionStatus
} from '$lib/submissions';

const MIGRATION_FILES = [
	'drizzle/0000_init.sql',
	'drizzle/0001_black_supreme_intelligence.sql'
] as const;

let client: PGlite;
let db: ReturnType<typeof drizzle>;
let store: PostgresSubmissionStore;

function splitStatements(sqlText: string): string[] {
	return sqlText
		.split('--> statement-breakpoint')
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

beforeAll(async () => {
	client = new PGlite();
	await client.waitReady;

	// PGlite runs PostgreSQL 17.x; provide a uuidv7() SQL shim matching PG 18's native uuidv7()
	await client.exec(`
		CREATE OR REPLACE FUNCTION uuidv7() RETURNS uuid AS $$
		DECLARE
			unix_ts_ms bytea;
			uuid_bytes bytea;
		BEGIN
			unix_ts_ms = substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3);
			uuid_bytes = unix_ts_ms || decode(md5(random()::text || clock_timestamp()::text), 'hex');
			uuid_bytes = set_byte(uuid_bytes, 6, (get_byte(uuid_bytes, 6) & 15) | 112);
			uuid_bytes = set_byte(uuid_bytes, 8, (get_byte(uuid_bytes, 8) & 63) | 128);
			RETURN encode(substring(uuid_bytes FROM 1 FOR 16), 'hex')::uuid;
		END
		$$ LANGUAGE plpgsql VOLATILE;
	`);

	for (const relPath of MIGRATION_FILES) {
		const sqlText = readFileSync(resolve(process.cwd(), relPath), 'utf8');
		for (const stmt of splitStatements(sqlText)) {
			await client.exec(stmt);
		}
	}

	db = drizzle(client);
	store = new PostgresSubmissionStore(db as unknown as PostgresJsDatabase);
});

afterAll(async () => {
	await client?.close();
});

beforeEach(async () => {
	await db.delete(submissionsTable);
	await db.delete(assetsTable);
});

const SAMPLE_PHOTO = {
	mimeType: 'image/webp',
	data: Buffer.from('fake-webp-photo-bytes')
};

const SAMPLE_AVATAR = {
	mimeType: 'image/webp',
	data: Buffer.from('fake-webp-avatar-bytes')
};

describe('PostgresSubmissionStore (real PostgreSQL integration)', () => {
	it('commits submission and assets together in a transaction and gates public asset visibility', async () => {
		const [id, token] = await store.addSubmissionWithAssets({
			user: {
				name: 'Miofa',
				country: 'JP',
				contact: { type: ContactType.DISCORD, info: 'miofa#0001' }
			},
			message: 'Happy anniversary Mio!',
			photoAsset: SAMPLE_PHOTO,
			profilePicAsset: SAMPLE_AVATAR
		});

		const submission = await store.getSubmission(id);
		expect(submission).toBeDefined();
		expect(submission?.status).toBe(SubmissionStatus.PENDING);
		expect(submission?.data.user.profilePic).toBeDefined();

		// Moderator can inspect pending assets, public endpoint cannot
		expect(await store.getAssetForModerator(submission!.data.photo)).toBeDefined();
		expect(await store.getPublicAsset(submission!.data.photo)).toBeUndefined();

		// Approving exposes both submission and assets publicly
		await store.updateStatus(id, SubmissionStatus.APPROVED);
		const publicPhoto = await store.getPublicAsset(submission!.data.photo);
		expect(publicPhoto?.mimeType).toBe('image/webp');
		expect(publicPhoto?.data.equals(SAMPLE_PHOTO.data)).toBe(true);

		// Valid token lookup succeeds; wrong token fails
		expect(await store.getSubmissionByToken(id, token)).toBeDefined();
		expect(await store.getSubmissionByToken(id, 'wrong-token')).toBeUndefined();
	});

	it('rolls back entire transaction when asset insertion fails', async () => {
		await expect(
			store.addSubmissionWithAssets({
				user: { name: 'Rollback Tester' },
				message: 'Should roll back',
				photoAsset: SAMPLE_PHOTO,
				profilePicAsset: {
					mimeType: null as unknown as string,
					data: Buffer.from('bad-avatar')
				}
			})
		).rejects.toThrow();

		const [{ value: subCount }] = await db.select({ value: count() }).from(submissionsTable);
		const [{ value: assetCount }] = await db.select({ value: count() }).from(assetsTable);
		expect(subCount).toBe(0);
		expect(assetCount).toBe(0);
	});

	it('cleans up unreferenced old assets when replacing photo and avatar', async () => {
		const [id, token] = await store.addSubmissionWithAssets({
			user: { name: 'Editor' },
			message: 'Initial message',
			photoAsset: SAMPLE_PHOTO,
			profilePicAsset: SAMPLE_AVATAR
		});

		const initial = await store.getSubmission(id);
		const oldPhotoId = initial!.data.photo;
		const oldAvatarId = initial!.data.user.profilePic!;

		await store.updateStatus(id, SubmissionStatus.APPROVED);

		await store.editSubmissionWithAssets(id, token, {
			user: { name: 'Editor Updated' },
			message: 'Updated message',
			photoAsset: { mimeType: 'image/webp', data: Buffer.from('new-photo') },
			profilePicAsset: { mimeType: 'image/webp', data: Buffer.from('new-avatar') }
		});

		const updated = await store.getSubmission(id);
		expect(updated?.status).toBe(SubmissionStatus.PENDING);
		expect(updated?.data.photo).not.toBe(oldPhotoId);
		expect(updated?.data.user.profilePic).not.toBe(oldAvatarId);

		// Old assets are deleted; only the 2 new assets remain
		const [{ value: assetCount }] = await db.select({ value: count() }).from(assetsTable);
		expect(assetCount).toBe(2);
		expect(await db.select().from(assetsTable).where(eq(assetsTable.id, oldPhotoId))).toHaveLength(
			0
		);
		expect(await db.select().from(assetsTable).where(eq(assetsTable.id, oldAvatarId))).toHaveLength(
			0
		);
	});

	it('preserves shared assets referenced by another submission across columns and cleans up when last reference is removed', async () => {
		const [idA, tokenA] = await store.addSubmissionWithAssets({
			user: { name: 'User A' },
			message: 'First submission',
			photoAsset: SAMPLE_PHOTO
		});
		const subA = await store.getSubmission(idA);
		const sharedAssetId = subA!.data.photo;

		// Submission B references the exact same asset UUID as its userProfilePic
		const [idB] = await store.addSubmission({
			user: { name: 'User B', profilePic: sharedAssetId },
			message: 'Second submission sharing asset',
			photo: sharedAssetId
		});

		// Replacing A's photo must NOT delete sharedAssetId because B still references it
		await store.editSubmissionWithAssets(idA, tokenA, {
			user: { name: 'User A' },
			message: 'Replaced A photo',
			photoAsset: { mimeType: 'image/webp', data: Buffer.from('a-new-photo') }
		});

		expect(
			await db.select().from(assetsTable).where(eq(assetsTable.id, sharedAssetId))
		).toHaveLength(1);

		// Deleting B removes the last reference, so sharedAssetId is now cleaned up
		await store.deleteSubmission(idB);
		expect(
			await db.select().from(assetsTable).where(eq(assetsTable.id, sharedAssetId))
		).toHaveLength(0);
	});

	it('enforces ON DELETE RESTRICT on assets and cleans up assets on deleteSubmission', async () => {
		const [id] = await store.addSubmissionWithAssets({
			user: { name: 'Deleter' },
			message: 'Delete me',
			photoAsset: SAMPLE_PHOTO,
			profilePicAsset: SAMPLE_AVATAR
		});

		const sub = await store.getSubmission(id);

		// Direct delete from assetsTable must fail due to FK RESTRICT
		await expect(
			db.delete(assetsTable).where(eq(assetsTable.id, sub!.data.photo))
		).rejects.toThrow();

		const deleted = await store.deleteSubmission(id);
		expect(deleted?.id).toBe(id);

		const [{ value: subCount }] = await db.select({ value: count() }).from(submissionsTable);
		const [{ value: assetCount }] = await db.select({ value: count() }).from(assetsTable);
		expect(subCount).toBe(0);
		expect(assetCount).toBe(0);
	});

	it('blocks moderator republishing and concurrent/subsequent edits on WITHDRAWN submissions', async () => {
		const [id, token] = await store.addSubmissionWithAssets({
			user: { name: 'Lifecycle User' },
			message: 'Lifecycle test',
			photoAsset: SAMPLE_PHOTO
		});

		await store.updateStatus(id, SubmissionStatus.APPROVED);
		expect((await store.getSubmission(id))?.status).toBe(SubmissionStatus.APPROVED);

		// Concurrent withdraw + edit serialized via FOR UPDATE
		await Promise.allSettled([
			store.withdrawSubmission(id, token),
			store.editSubmissionWithAssets(id, token, {
				user: { name: 'Lifecycle User' },
				message: 'Concurrent edit'
			})
		]);

		// Ensure submission is withdrawn (if edit won first, withdraw now)
		const current = await store.getSubmission(id);
		if (current?.status !== SubmissionStatus.WITHDRAWN) {
			await store.withdrawSubmission(id, token);
		}

		// Once withdrawn, edit, duplicate withdraw, and moderator republish all fail
		await expect(
			store.editSubmissionWithAssets(id, token, {
				user: { name: 'Lifecycle User' },
				message: 'Edit after withdraw'
			})
		).rejects.toBeInstanceOf(InvalidStatusTransition);

		await expect(store.withdrawSubmission(id, token)).rejects.toBeInstanceOf(
			InvalidStatusTransition
		);
		await expect(store.updateStatus(id, SubmissionStatus.APPROVED)).rejects.toBeInstanceOf(
			InvalidStatusTransition
		);
		await expect(store.updateStatus(id, SubmissionStatus.PENDING)).rejects.toBeInstanceOf(
			InvalidStatusTransition
		);

		// Wrong token is still rejected
		await expect(store.withdrawSubmission(id, 'bad-token')).rejects.toBeInstanceOf(
			InvalidSubmissionToken
		);
	});
});

describe('Asset endpoint error classification', () => {
	it('returns 503 for database-unavailable errors and 500 for unexpected non-DB exceptions', async () => {
		vi.resetModules();

		const dbErr = Object.assign(new Error('Failed query'), {
			name: 'DrizzleQueryError',
			cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })
		});

		const mockStore = {
			getPublicAsset: vi
				.fn()
				.mockRejectedValueOnce(dbErr)
				.mockRejectedValueOnce(new TypeError('Bug'))
		};

		vi.doMock('$lib/submissions', () => ({
			getStore: () => mockStore
		}));
		vi.doMock('$lib/server/auth', () => ({
			isModeratorAuthenticated: () => false
		}));

		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { GET } = await import('../../routes/assets/[id]/+server');

		const res503 = await GET({
			params: { id: '00000000-0000-0000-0000-000000000001' }
		} as Parameters<typeof GET>[0]);
		expect(res503.status).toBe(503);
		expect(res503.headers.get('Cache-Control')).toBe('private, no-store');
		expect(res503.headers.get('X-Content-Type-Options')).toBe('nosniff');

		const res500 = await GET({
			params: { id: '00000000-0000-0000-0000-000000000001' }
		} as Parameters<typeof GET>[0]);
		expect(res500.status).toBe(500);
		expect(res500.headers.get('Cache-Control')).toBe('private, no-store');
		expect(res500.headers.get('X-Content-Type-Options')).toBe('nosniff');

		consoleSpy.mockRestore();
		vi.doUnmock('$lib/submissions');
		vi.doUnmock('$lib/server/auth');
	});
});
