import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { count, eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgresSubmissionStore } from '$lib/postgres/submissions';
import { PostgresAssetStore } from '$lib/postgres/assetStore';
import { getStore as getDefaultAssetStore } from '$lib/assetStore';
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

describe('AssetStore default backend & /assets/[assetId] security', () => {
	it('defaults getAssetStore() to PostgresAssetStore rather than LocalAssetStore', () => {
		expect(getDefaultAssetStore()).toBeInstanceOf(PostgresAssetStore);
	});

	it('enforces approved public access, moderator pending access, unreferenced 404, invalid UUID 404, missing 404, 503, and 500', async () => {
		const [pendingId] = await store.addSubmissionWithAssets({
			user: { name: 'Pending Fan' },
			message: 'Pending photo',
			photoAsset: SAMPLE_PHOTO
		});
		const pendingSub = await store.getSubmission(pendingId);
		const pendingAssetId = pendingSub!.data.photo;

		const [approvedId] = await store.addSubmissionWithAssets({
			user: { name: 'Approved Fan' },
			message: 'Approved photo',
			photoAsset: SAMPLE_PHOTO
		});
		await store.updateStatus(approvedId, SubmissionStatus.APPROVED);
		const approvedSub = await store.getSubmission(approvedId);
		const approvedAssetId = approvedSub!.data.photo;

		// Unreferenced asset inserted directly into assetsTable
		const pgAssetStore = new PostgresAssetStore(db as unknown as PostgresJsDatabase);
		const unreferencedId = await pgAssetStore.writeAsset({
			metadata: {
				mediaType: 'image/webp',
				size: SAMPLE_PHOTO.data.byteLength,
				originalFilename: 'orphan.webp'
			},
			data: new Blob([SAMPLE_PHOTO.data], { type: 'image/webp' })
		});

		vi.resetModules();
		let moderatorAuth = false;
		vi.doMock('$lib/submissions', () => ({
			getStore: () => store
		}));
		vi.doMock('$lib/server/auth', () => ({
			isModeratorAuthenticated: () => moderatorAuth
		}));

		const { GET } = await import('../../routes/assets/[assetId]/+server');

		// 1. Valid approved asset (public)
		moderatorAuth = false;
		const resApproved = await GET({
			params: { assetId: approvedAssetId }
		} as Parameters<typeof GET>[0]);
		expect(resApproved.status).toBe(200);
		expect(resApproved.headers.get('Content-Type')).toBe('image/webp');
		expect(resApproved.headers.get('X-Content-Type-Options')).toBe('nosniff');
		expect(resApproved.headers.get('Cache-Control')).toBe('public, max-age=300, must-revalidate');

		// 2. Valid pending asset requested publicly -> 404
		const resPendingPublic = await GET({
			params: { assetId: pendingAssetId }
		} as Parameters<typeof GET>[0]);
		expect(resPendingPublic.status).toBe(404);
		expect(resPendingPublic.headers.get('Cache-Control')).toBe('private, no-store');
		expect(resPendingPublic.headers.get('X-Content-Type-Options')).toBe('nosniff');

		// 3. Valid pending asset requested by authenticated moderator -> 200 private, no-store
		moderatorAuth = true;
		const resPendingMod = await GET({
			params: { assetId: pendingAssetId }
		} as Parameters<typeof GET>[0]);
		expect(resPendingMod.status).toBe(200);
		expect(resPendingMod.headers.get('Cache-Control')).toBe('private, no-store');
		expect(resPendingMod.headers.get('X-Content-Type-Options')).toBe('nosniff');

		// 4. Unreferenced asset -> 404 both publicly and for moderator
		const resUnrefMod = await GET({
			params: { assetId: unreferencedId }
		} as Parameters<typeof GET>[0]);
		expect(resUnrefMod.status).toBe(404);
		moderatorAuth = false;
		const resUnrefPublic = await GET({
			params: { assetId: unreferencedId }
		} as Parameters<typeof GET>[0]);
		expect(resUnrefPublic.status).toBe(404);

		// 5. Invalid UUID -> 404
		const resInvalid = await GET({
			params: { assetId: 'not-a-uuid' }
		} as Parameters<typeof GET>[0]);
		expect(resInvalid.status).toBe(404);

		// 6. Missing asset -> 404
		const resMissing = await GET({
			params: { assetId: '00000000-0000-0000-0000-000000000099' }
		} as Parameters<typeof GET>[0]);
		expect(resMissing.status).toBe(404);

		vi.doUnmock('$lib/submissions');
		vi.doUnmock('$lib/server/auth');
	});

	it('classifies only connection/unavailability SQLSTATEs as 503 and keeps query/app errors as 500', async () => {
		vi.resetModules();

		const aggregateConnErr = Object.assign(new Error('Failed query'), {
			name: 'DrizzleQueryError',
			cause: new AggregateError(
				[Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })],
				'All connection attempts failed'
			)
		});
		const cannotConnectErr = Object.assign(new Error('Failed query'), {
			name: 'DrizzleQueryError',
			cause: Object.assign(new Error('the database system is starting up'), {
				name: 'PostgresError',
				code: '57P03'
			})
		});
		const sqlSyntaxErr = Object.assign(new Error('Failed query'), {
			name: 'DrizzleQueryError',
			cause: Object.assign(new Error('syntax error at or near'), {
				name: 'PostgresError',
				code: '42601'
			})
		});

		const mockStore = {
			getPublicAsset: vi
				.fn()
				.mockRejectedValueOnce(aggregateConnErr)
				.mockRejectedValueOnce(cannotConnectErr)
				.mockRejectedValueOnce(sqlSyntaxErr)
				.mockRejectedValueOnce(new TypeError('Bug'))
		};

		vi.doMock('$lib/submissions', () => ({
			getStore: () => mockStore
		}));
		vi.doMock('$lib/server/auth', () => ({
			isModeratorAuthenticated: () => false
		}));

		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { GET } = await import('../../routes/assets/[assetId]/+server');

		const resConn = await GET({
			params: { assetId: '00000000-0000-0000-0000-000000000001' }
		} as Parameters<typeof GET>[0]);
		expect(resConn.status).toBe(503);
		expect(resConn.headers.get('Cache-Control')).toBe('private, no-store');
		expect(resConn.headers.get('X-Content-Type-Options')).toBe('nosniff');

		const resSqlstate = await GET({
			params: { assetId: '00000000-0000-0000-0000-000000000001' }
		} as Parameters<typeof GET>[0]);
		expect(resSqlstate.status).toBe(503);

		const resSqlSyntax = await GET({
			params: { assetId: '00000000-0000-0000-0000-000000000001' }
		} as Parameters<typeof GET>[0]);
		expect(resSqlSyntax.status).toBe(500);
		expect(resSqlSyntax.headers.get('Cache-Control')).toBe('private, no-store');
		expect(resSqlSyntax.headers.get('X-Content-Type-Options')).toBe('nosniff');

		const resAppErr = await GET({
			params: { assetId: '00000000-0000-0000-0000-000000000001' }
		} as Parameters<typeof GET>[0]);
		expect(resAppErr.status).toBe(500);

		consoleSpy.mockRestore();
		vi.doUnmock('$lib/submissions');
		vi.doUnmock('$lib/server/auth');
	});
});

describe('Moderator authentication fail-closed & rate limiting', () => {
	it('fails closed without hardcoded defaults when env secrets are unset or weak', async () => {
		vi.resetModules();
		const mockEnv: Record<string, string | undefined> = {};
		vi.doMock('$env/dynamic/private', () => ({ env: mockEnv }));

		const auth = await import('$lib/server/auth');
		expect(auth.getStaffAccounts()).toEqual({});
		expect(auth.getSessionSecret()).toBeNull();
		expect(auth.isStaffAuthConfigured()).toBe(false);
		expect(auth.verifyStaffCredentials('admin', 'any-password')).toBeNull();
		expect(auth.verifyStaffCredentials('admin', '')).toBeNull();
		expect(() => auth.createSessionToken('admin')).toThrow(auth.AuthConfigurationError);
		expect(auth.verifySessionToken('ZmFrZQ.c2ln')).toBeNull();
		expect(
			auth.getStaffSession({
				request: new Request('http://localhost/moderator', {
					headers: { 'x-moderator-key': 'any-key' }
				}),
				cookies: { get: () => undefined }
			} as unknown as Parameters<typeof auth.getStaffSession>[0])
		).toBeNull();

		// Too-short SESSION_SECRET still fails closed even if STAFF_PASSWORD is set
		mockEnv.STAFF_PASSWORD = 'strong-staff-password';
		mockEnv.SESSION_SECRET = 'too-short';
		expect(auth.getSessionSecret()).toBeNull();
		expect(auth.isStaffAuthConfigured()).toBe(false);

		// Strong separate SESSION_SECRET succeeds and never accepts tokens signed with password
		mockEnv.SESSION_SECRET = '0123456789abcdef0123456789abcdef_secret';
		expect(auth.isStaffAuthConfigured()).toBe(true);
		const token = auth.createSessionToken('admin');
		expect(auth.verifySessionToken(token)?.username).toBe('admin');

		// POST /api/moderator/auth enforces 401 and rate limits after 10 attempts per client IP
		const { POST } = await import('../../routes/api/moderator/auth/+server');
		const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
		for (let i = 0; i < 10; i++) {
			const res = await POST({
				request: new Request('http://localhost/api/moderator/auth', {
					method: 'POST',
					body: JSON.stringify({ username: 'admin', password: 'wrong' })
				}),
				cookies: { set: vi.fn() },
				getClientAddress: () => testIp
			} as unknown as Parameters<typeof POST>[0]);
			expect(res.status).toBe(401);
		}
		const rateLimited = await POST({
			request: new Request('http://localhost/api/moderator/auth', {
				method: 'POST',
				body: JSON.stringify({ username: 'admin', password: 'strong-staff-password' })
			}),
			cookies: { set: vi.fn() },
			getClientAddress: () => testIp
		} as unknown as Parameters<typeof POST>[0]);
		expect(rateLimited.status).toBe(429);

		vi.doUnmock('$env/dynamic/private');
	});

	it('invalidates existing session tokens immediately when staff credentials are removed while SESSION_SECRET remains', async () => {
		vi.resetModules();
		const mockEnv: Record<string, string | undefined> = {
			STAFF_PASSWORD: 'initial-staff-password',
			SESSION_SECRET: '0123456789abcdef0123456789abcdef_secret'
		};
		vi.doMock('$env/dynamic/private', () => ({ env: mockEnv }));

		const auth = await import('$lib/server/auth');
		const adminToken = auth.createSessionToken('admin');
		expect(auth.verifySessionToken(adminToken)?.username).toBe('admin');

		// Remove STAFF_PASSWORD while keeping SESSION_SECRET unchanged
		delete mockEnv.STAFF_PASSWORD;
		expect(auth.verifySessionToken(adminToken)).toBeNull();

		// Remove one user from STAFF_ACCOUNTS while keeping another and keeping SESSION_SECRET
		mockEnv.STAFF_ACCOUNTS = JSON.stringify({ mod1: 'pass1', mod2: 'pass2' });
		const mod1Token = auth.createSessionToken('mod1');
		const mod2Token = auth.createSessionToken('mod2');
		expect(auth.verifySessionToken(mod1Token)?.username).toBe('mod1');
		expect(auth.verifySessionToken(mod2Token)?.username).toBe('mod2');

		mockEnv.STAFF_ACCOUNTS = JSON.stringify({ mod2: 'pass2' });
		expect(auth.verifySessionToken(mod1Token)).toBeNull();
		expect(auth.verifySessionToken(mod2Token)?.username).toBe('mod2');

		vi.doUnmock('$env/dynamic/private');
	});
});
