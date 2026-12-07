import { describe, expect, it, vi } from 'vitest';
import {
	InvalidStatusTransition,
	InvalidSubmissionToken,
	SubmissionStatus,
	TestSubmissionStore
} from '$lib/submissions';
import {
	checkTokenAttemptRateLimit,
	decodeEditToken,
	encodeEditToken,
	generateEditTokenSecret,
	getTrackedRateLimitKeyCount,
	hashEditToken,
	InvalidEncodedToken,
	MAX_TRACKED_KEYS
} from '$lib/server/tokens';

describe('Phase 3: SHA-256 Edit-Token Security & Rate Limiting', () => {
	it('generates 32-byte Base64URL secrets and fixed 64-char SHA-256 hex hashes', () => {
		const secretA = generateEditTokenSecret();
		const secretB = generateEditTokenSecret();

		expect(secretA).not.toBe(secretB);
		expect(Buffer.from(secretA, 'base64url').length).toBe(32);

		const hashA = hashEditToken(secretA);
		expect(hashA).toMatch(/^[0-9a-f]{64}$/);
		expect(hashA).toBe(hashEditToken(secretA));
		expect(hashA).not.toBe(secretA);
	});

	it('encodes and decodes edit tokens cleanly and rejects malformed tokens', () => {
		const encoded = encodeEditToken('sub-123', 'secret-abc');
		expect(decodeEditToken(encoded)).toEqual(['sub-123', 'secret-abc']);

		expect(() => decodeEditToken('not-valid-base64-without-colon')).toThrow(InvalidEncodedToken);
		expect(() => decodeEditToken(Buffer.from(':missing-id').toString('base64url'))).toThrow(
			InvalidEncodedToken
		);
	});

	it('rate-limits excessive token verification attempts', () => {
		const key = `test-rate-${Date.now()}`;
		for (let i = 0; i < 10; i++) {
			expect(checkTokenAttemptRateLimit(key)).toBe(true);
		}
		expect(checkTokenAttemptRateLimit(key)).toBe(false);
	});

	it('prunes expired entries from the in-memory rate-limiter tracker', () => {
		const start = Date.now() + 120_000;
		vi.useFakeTimers();
		vi.setSystemTime(start);

		for (let i = 0; i < 20; i++) {
			expect(checkTokenAttemptRateLimit(`prune-ip-${i}`)).toBe(true);
		}
		expect(getTrackedRateLimitKeyCount()).toBeGreaterThanOrEqual(20);

		vi.advanceTimersByTime(61_000);
		expect(checkTokenAttemptRateLimit('prune-fresh-ip')).toBe(true);
		expect(getTrackedRateLimitKeyCount()).toBe(1);

		vi.useRealTimers();
	});

	it('preserves active counters and fails closed for new untracked keys at MAX_TRACKED_KEYS', () => {
		const start = Date.now() + 240_000;
		vi.useFakeTimers();
		vi.setSystemTime(start);

		// Expire any entries from earlier tests cleanly
		expect(checkTokenAttemptRateLimit('cap-seed')).toBe(true);
		vi.advanceTimersByTime(61_000);
		expect(checkTokenAttemptRateLimit('cap-active-0')).toBe(true);

		// Exhaust cap-active-0's remaining 9 attempts
		for (let i = 1; i < 10; i++) {
			expect(checkTokenAttemptRateLimit('cap-active-0')).toBe(true);
		}
		expect(checkTokenAttemptRateLimit('cap-active-0')).toBe(false);

		// Fill up to MAX_TRACKED_KEYS with unique active keys
		const remaining = MAX_TRACKED_KEYS - getTrackedRateLimitKeyCount();
		for (let i = 0; i < remaining; i++) {
			expect(checkTokenAttemptRateLimit(`cap-fill-${i}`)).toBe(true);
		}
		expect(getTrackedRateLimitKeyCount()).toBe(MAX_TRACKED_KEYS);

		// New untracked key is rejected fail-closed while tracker is full with active entries
		expect(checkTokenAttemptRateLimit('cap-overflow-new-ip')).toBe(false);
		expect(getTrackedRateLimitKeyCount()).toBe(MAX_TRACKED_KEYS);

		// Existing blocked key was NOT evicted and remains blocked
		expect(checkTokenAttemptRateLimit('cap-active-0')).toBe(false);

		// Once active entries expire, new keys are accepted again
		vi.advanceTimersByTime(61_000);
		expect(checkTokenAttemptRateLimit('cap-after-expiry')).toBe(true);
		expect(getTrackedRateLimitKeyCount()).toBe(1);

		vi.useRealTimers();
	});
});

describe('Phase 3: Server-Enforced Lifecycle Transitions & Token Lookup', () => {
	it('enforces lookup, edit, and withdrawal transition rules', async () => {
		const store = new TestSubmissionStore();
		const [id, token] = await store.addSubmissionWithAssets({
			user: { name: 'Tester' },
			message: 'Initial message',
			photoAsset: { mimeType: 'image/webp', data: Buffer.from('img-1') }
		});

		// Token lookup succeeds for valid token, returns undefined for wrong token
		expect((await store.getSubmissionByToken(id, token))?.id).toBe(id);
		expect(await store.getSubmissionByToken(id, 'wrong')).toBeUndefined();

		// Denied submission can be edited (resets to PENDING) but cannot be withdrawn
		await store.updateStatus(id, SubmissionStatus.DENIED);
		await expect(store.withdrawSubmission(id, token)).rejects.toThrow(InvalidStatusTransition);
		await store.editSubmissionWithAssets(id, token, {
			user: { name: 'Tester' },
			message: 'Fixed message'
		});
		expect((await store.getSubmission(id))?.status).toBe(SubmissionStatus.PENDING);

		// Pending submission can be withdrawn; once WITHDRAWN it cannot be edited or withdrawn again
		await store.withdrawSubmission(id, token);
		expect((await store.getSubmission(id))?.status).toBe(SubmissionStatus.WITHDRAWN);
		await expect(
			store.editSubmissionWithAssets(id, token, {
				user: { name: 'Tester' },
				message: 'Attempt edit after withdraw'
			})
		).rejects.toThrow(InvalidStatusTransition);
		await expect(store.withdrawSubmission(id, token)).rejects.toThrow(InvalidStatusTransition);
		await expect(store.updateStatus(id, SubmissionStatus.APPROVED)).rejects.toThrow(
			InvalidStatusTransition
		);
		await expect(store.withdrawSubmission(id, 'wrong-token')).rejects.toThrow(
			InvalidSubmissionToken
		);
	});
});
