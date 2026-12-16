import { expect, test } from '@playwright/test';

test.describe('End-to-End Acceptance & Security Checks', () => {
	test('homepage renders hero and OpenGraph banner', async ({ page, request }) => {
		await page.goto('/');

		await expect(page.getByText('DECEMBER 2018 • 8 YEARS WITH OUR OSHI')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'HAPPY 8TH ANNIVERSARY' })).toBeVisible();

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
});
