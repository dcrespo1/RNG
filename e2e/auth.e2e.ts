import { expect, test, type Browser, type Page } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { playerPage, refuseSignIn, resetLobbies, signInAs, submitSignIn } from './helpers';

test.beforeEach(resetLobbies);

const signInLink = (page: Page) => page.getByRole('link', { name: 'Sign in through Steam' });
const g5Cookie = async (page: Page) =>
	(await page.context().cookies()).find((c) => c.name === 'G5API');

async function expectSignedOut(page: Page) {
	await expect(signInLink(page)).toBeVisible();
	await expect(page.getByTestId('current-user')).toHaveCount(0);
}

test("the sign-in link leads to G5API's Steam sign-in", async ({ page }) => {
	await page.goto('/');
	await signInLink(page).click();
	await expect(page.getByRole('heading', { name: 'Mock G5API sign-in' })).toBeVisible();
	expect(new URL(page.url()).pathname).toBe('/auth/steam');
});

test('a member signs in, sees their name and no admin links, and signs out', async ({ page }) => {
	await page.goto('/');
	await signInLink(page).click();
	await submitSignIn(page, E2E.member);
	await expect(page).toHaveURL('/');
	await expect(page.getByTestId('current-user')).toContainText(E2E.member.name);
	await expect(page.getByTestId('persona-name')).toHaveText(E2E.member.name);
	for (const name of ['Maps', 'Servers', 'Allow-list'])
		await expect(page.getByRole('link', { name })).toHaveCount(0);

	await page.getByRole('link', { name: 'Sign out' }).click();
	await expect(page).toHaveURL('/');
	await expectSignedOut(page);
	expect(await g5Cookie(page)).toBeUndefined();
});

test('a refused account gets the "You\'re not on the list" page and no session', async ({
	page
}) => {
	const res = await refuseSignIn(page, E2E.stranger);
	expect(res.status()).toBe(403);
	await expect(page.getByRole('heading', { name: "You're not on the list" })).toBeVisible();

	await page.goto('/');
	await expectSignedOut(page);
	expect(await g5Cookie(page)).toBeUndefined();
});

test("any other failed sign-in says it didn't complete and offers another try", async ({
	page
}) => {
	await page.goto('/g5api/connected?loginError=login_failed');
	await expect(page.getByRole('heading', { name: "G5API sign-in didn't complete" })).toBeVisible();
	await page.getByRole('link', { name: 'Connect to G5API again' }).click();
	await submitSignIn(page, E2E.member);
	await expect(page.getByTestId('current-user')).toContainText(E2E.member.name);
});

test('removing someone signs them out on their next request, until they are allowed again', async ({
	browser
}) => {
	const guest = await playerPage(browser, E2E.guest);
	await expect(guest.getByTestId('current-user')).toContainText(E2E.guest.name);

	const elsewhere = await (await browser.newContext()).newPage();
	await refuseSignIn(elsewhere, E2E.guest);

	await guest.reload();
	await expectSignedOut(guest);
	expect(await g5Cookie(guest)).toBeUndefined();

	await signInAs(guest, E2E.guest);
	await expect(guest.getByTestId('current-user')).toContainText(E2E.guest.name);
});

// A session that ends while a page is open shows on the next click, without a reload.
async function removeWhileOnHomePage(browser: Browser, who: typeof E2E.admin | typeof E2E.guest) {
	const page = await playerPage(browser, who);
	// Hydrated, so what follows stays in the same document.
	await page.waitForLoadState('networkidle');
	await page.evaluate(() => ((window as { sameDocument?: boolean }).sameDocument = true));
	await refuseSignIn(await (await browser.newContext()).newPage(), who);
	return page;
}
const sameDocument = (page: Page) =>
	page.evaluate(() => (window as { sameDocument?: boolean }).sameDocument);

test('a removed admin following a link from the home page is shown as signed out', async ({
	browser
}) => {
	const admin = await removeWhileOnHomePage(browser, E2E.admin);

	await admin.getByRole('link', { name: 'Maps' }).click();
	await expectSignedOut(admin);
	expect(await sameDocument(admin)).toBe(true);

	await signInLink(admin).click();
	await submitSignIn(admin, E2E.admin);
	await expect(admin).toHaveURL('/admin/maps');
});

test('a removed member submitting a form on the home page is shown as signed out', async ({
	browser
}) => {
	const guest = await removeWhileOnHomePage(browser, E2E.guest);

	await guest.getByRole('button', { name: 'Create a lobby' }).click();
	await expectSignedOut(guest);
	expect(await sameDocument(guest)).toBe(true);
});

test('site admin pages are for G5API super admins', async ({ browser }) => {
	const bob = await playerPage(browser, E2E.member);
	for (const path of ['/admin/maps', '/admin/servers'])
		expect((await bob.goto(path))?.status(), path).toBe(403);

	const admin = await playerPage(browser, E2E.admin);
	for (const name of ['Maps', 'Servers'])
		await expect(admin.getByRole('link', { name })).toBeVisible();
	await expect(admin.getByRole('link', { name: 'Allow-list' })).toHaveCount(0);
	expect((await admin.goto('/admin/allowlist'))?.status()).toBe(404);
});

test('an off-site next lands on the home page', async ({ page }) => {
	await signInAs(page, E2E.member, '//evil.example');
	await expect(page).toHaveURL('/');
	await expect(page.getByTestId('current-user')).toContainText(E2E.member.name);
});

test("pages never contain the user's G5API key or session cookie", async ({ page }) => {
	await signInAs(page, E2E.admin);
	await page.getByRole('button', { name: 'Create a lobby' }).click();
	await expect(page).toHaveURL(/\/lobby\/[A-Z2-9]{6}$/);
	const lobby = new URL(page.url()).pathname;
	const session = (await g5Cookie(page))!.value;

	const pages = ['/', lobby, '/admin/maps', '/admin/servers', '/admin/servers/new'];
	for (const path of pages) {
		for (const url of [path, `${path.replace(/\/$/, '')}/__data.json`]) {
			const res = await page.request.get(url);
			expect(res.status(), url).toBe(200);
			const body = await res.text();
			// The response is the signed-in one.
			expect(body, url).toContain(E2E.admin.name);
			expect(body, url).not.toContain('mock-secret-api-key');
			expect(body, url).not.toContain(session);
		}
	}
});
