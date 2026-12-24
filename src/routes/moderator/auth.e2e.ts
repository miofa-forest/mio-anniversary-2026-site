import { expect, test, type APIRequestContext } from '@playwright/test';

async function doAuth(request: APIRequestContext, userId: string): Promise<void> {
	const authResponse = await request.post('/api/auth/sign-in/static', {
		data: { userId: userId }
	});
	await expect(authResponse).toBeOK();

	const authBody = await authResponse.json();
	expect(authBody.user.id).toEqual(userId);
}

test.describe('Authentication checks', () => {
	test('Anonymous user', async ({ page }) => {
		await page.route('/auth/signin**', (route) => route.abort());

		await page.goto('/moderator');
		await expect(page).toHaveURL((url) => {
			const path = url.pathname;
			const params = url.searchParams;
			return path === '/auth/signin' && params.get('callbackUrl') === '/moderator';
		});
	});
	test('Non-mod user', async ({ page, context }) => {
		// Sign in
		await doAuth(page.request, 'user');

		// Sanity check that the session cookie was saved
		const cookies = await context.cookies();
		expect(cookies.length).toBeGreaterThan(0);

		await page.route('/auth/signin**', (route) => route.abort());

		const response = await page.goto('/moderator');
		expect(response).not.toBeNull();
		expect(response?.status()).toBe(403);
	});
	test('Mod user', async ({ page, context }) => {
		// Sign in
		await doAuth(page.request, 'moderator');

		// Sanity check that the session cookie was saved
		const cookies = await context.cookies();
		expect(cookies.length).toBeGreaterThan(0);

		page.on('framenavigated', (frame) => {
			if (frame === page.mainFrame()) {
				console.log('Navigated to:', frame.url());
			}
		});

		await page.route('/auth/signin**', async (route) => route.abort());

		await page.goto('/moderator');
		await expect(page).toHaveURL('/moderator');
		await expect(page.getByText('@moderator', { exact: true })).toBeVisible();
	});
});
