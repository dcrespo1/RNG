import { expect, test } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { signInAs } from './helpers';

test('the sign-in button sends you to Steam OpenID', async ({ request }) => {
	const res = await request.get('/auth/steam/login', { maxRedirects: 0 });
	expect(res.status()).toBe(303);
	const to = new URL(res.headers()['location']);
	expect(to.origin + to.pathname).toBe('https://steamcommunity.com/openid/login');
	expect(to.searchParams.get('openid.return_to')).toMatch(/\/auth\/steam\/callback$/);
});

test('an allow-listed member signs in, sees their name, and signs out', async ({ page }) => {
	await signInAs(page, E2E.member);
	await expect(page.getByTestId('current-user')).toContainText(E2E.member.name);
	await expect(page.getByTestId('persona-name')).toHaveText(E2E.member.name);
	await expect(page.getByRole('link', { name: 'Allow-list' })).toHaveCount(0);

	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page.getByRole('link', { name: 'Sign in through Steam' })).toBeVisible();
	expect((await page.context().cookies()).find((c) => c.name === 'rng_session')).toBeUndefined();
});

test('a SteamID64 not on the list gets 403 and no cookie', async ({ page }) => {
	const res = await signInAs(page, E2E.stranger);
	expect(res?.status()).toBe(403);
	await expect(page.getByRole('heading', { name: "You're not on the list" })).toBeVisible();
	expect(await page.context().cookies()).toHaveLength(0);
});

test('a forged Steam callback is rejected', async ({ page }) => {
	const forged = 'https://steamcommunity.com/openid/id/76561198000000001';
	const q = new URLSearchParams({
		'openid.ns': 'http://specs.openid.net/auth/2.0',
		'openid.mode': 'id_res',
		'openid.op_endpoint': 'https://evil.example/openid/login',
		'openid.claimed_id': forged,
		'openid.identity': forged
	});
	const res = await page.goto(`/auth/steam/callback?${q}`);
	expect(res?.status()).toBe(401);
	expect(await page.context().cookies()).toHaveLength(0);
});

test('members cannot open the admin page', async ({ page }) => {
	await signInAs(page, E2E.member);
	const res = await page.goto('/admin/allowlist');
	expect(res?.status()).toBe(403);
});

test('admin adds a player, and removing them ends their session on the next request', async ({
	browser
}) => {
	const adminCtx = await browser.newContext();
	const guestCtx = await browser.newContext();
	const admin = await adminCtx.newPage();
	const guest = await guestCtx.newPage();

	// Not on the list yet.
	expect((await signInAs(guest, E2E.guest))?.status()).toBe(403);

	await signInAs(admin, E2E.admin);
	await admin.getByRole('link', { name: 'Allow-list' }).click();
	await admin
		.getByLabel('SteamID64 or profile URL')
		.fill(`https://steamcommunity.com/profiles/${E2E.guest.steamId}/`);
	await admin.getByLabel('Note').fill('friend of Bob');
	await admin.getByRole('button', { name: 'Add' }).click();
	const row = admin.getByTestId(`allow-row-${E2E.guest.steamId}`);
	await expect(row).toContainText('friend of Bob');

	// Now the guest can sign in.
	await signInAs(guest, E2E.guest);
	await expect(guest.getByTestId('current-user')).toContainText(E2E.guest.name);

	await row.getByRole('button', { name: 'Remove' }).click();
	await expect(row).toHaveCount(0);

	// The guest's very next request is anonymous.
	await guest.reload();
	await expect(guest.getByRole('link', { name: 'Sign in through Steam' })).toBeVisible();
	await expect(guest.getByTestId('current-user')).toHaveCount(0);

	await adminCtx.close();
	await guestCtx.close();
});

test('the admin page validates input and refuses duplicates', async ({ page }) => {
	await signInAs(page, E2E.admin);
	await page.goto('/admin/allowlist');
	await page.getByLabel('SteamID64 or profile URL').fill('12345');
	await page.getByRole('button', { name: 'Add' }).click();
	await expect(page.getByRole('alert')).toContainText('Not a SteamID64');
	await page.getByLabel('SteamID64 or profile URL').fill(E2E.member.steamId);
	await page.getByRole('button', { name: 'Add' }).click();
	await expect(page.getByRole('alert')).toContainText('already on the list');
});
