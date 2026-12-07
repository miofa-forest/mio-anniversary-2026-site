import { expect, test } from '@playwright/test';

test.describe('End-to-End Acceptance & Security Checks', () => {
	test('homepage renders hero, OpenGraph banner, and distinguishes DB failure from empty state', async ({
		page,
		request
	}) => {
		await page.goto('/');

		await expect(page.getByText('DECEMBER 2018 • 8 YEARS WITH OUR OSHI')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'HAPPY 8TH ANNIVERSARY' })).toBeVisible();

		// Without a running local Postgres instance, album must show explicit error state (never fake empty state)
		await expect(page.getByRole('heading', { name: 'Could Not Load Travel Book' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'No Approved Entries Yet' })).toHaveCount(0);

		// OpenGraph banner metadata & no duplicate twitter:title/description
		const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
		expect(ogImage).toMatch(/\/og-banner\.png$/);
		await expect(page.locator('meta[name="twitter:title"]')).toHaveCount(0);
		await expect(page.locator('meta[name="twitter:description"]')).toHaveCount(0);

		const ogRes = await request.get('/og-banner.png');
		expect(ogRes.status()).toBe(200);
		expect(ogRes.headers()['content-type']).toContain('image/png');
	});

	test('submit page uses optional explicit contact selector and has no username/password fields', async ({
		page
	}) => {
		await page.goto('/submit');

		await expect(
			page.getByRole('heading', { name: 'Submit to the Travel & Memory Collection' })
		).toBeVisible();
		await expect(page.locator('#username-input')).toHaveCount(0);
		await expect(page.locator('#password-input')).toHaveCount(0);

		const contactSelect = page.locator('#contact-type-select');
		await expect(contactSelect).toBeVisible();
		await expect(page.locator('#contact-input')).toHaveCount(0);

		await contactSelect.selectOption('TWITTER');
		await expect(page.locator('#contact-input')).toBeVisible();

		await contactSelect.selectOption('');
		await expect(page.locator('#contact-input')).toHaveCount(0);
	});

	test('gear modal uses edit token instead of username/password', async ({ page }) => {
		await page.goto('/');
		await page.getByRole('button', { name: 'Account & Settings Portal' }).click();

		await expect(page.getByRole('heading', { name: 'Account & Settings' })).toBeVisible();
		await expect(page.locator('#fan-token')).toBeVisible();
		await expect(page.locator('#fan-user')).toHaveCount(0);
		await expect(page.locator('#fan-pass')).toHaveCount(0);
	});

	test('moderator page is gated and asset/legacy endpoints enforce security boundaries', async ({
		page,
		request
	}) => {
		await page.goto('/moderator');
		await expect(page.getByRole('heading', { name: 'Staff Sign-In' })).toBeVisible();
		await expect(page.locator('.submissions-table')).toHaveCount(0);

		// Invalid asset ID returns 404 with private, no-store and nosniff
		const invalidAssetRes = await request.get('/assets/not-a-uuid');
		expect(invalidAssetRes.status()).toBe(404);
		expect(invalidAssetRes.headers()['cache-control']).toBe('private, no-store');
		expect(invalidAssetRes.headers()['x-content-type-options']).toBe('nosniff');

		// Valid UUID when DB is offline returns controlled 503 (never 200 or 500 leak) with private, no-store
		const assetRes = await request.get('/assets/00000000-0000-0000-0000-000000000000');
		expect(assetRes.status()).toBe(503);
		expect(assetRes.headers()['cache-control']).toBe('private, no-store');
		expect(assetRes.headers()['x-content-type-options']).toBe('nosniff');

		// Retired legacy REST routes are completely gone (404)
		expect((await request.get('/api/submissions')).status()).toBe(404);
		expect((await request.post('/api/submissions')).status()).toBe(404);
		expect((await request.get('/api/moderator/submissions')).status()).toBe(404);
		expect((await request.get('/uploads/test.webp')).status()).toBe(404);
	});
});
