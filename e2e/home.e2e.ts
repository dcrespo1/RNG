import { expect, test } from '@playwright/test';

test('home page renders with a Steam sign-in button', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('PUGmonkey');
	await expect(page.getByRole('link', { name: 'Sign in through Steam' })).toBeVisible();
});

test('healthz reports the database', async ({ request }) => {
	const res = await request.get('/healthz');
	expect(res.status()).toBe(200);
	expect(await res.json()).toMatchObject({ status: 'ok', db: 'ok' });
});
