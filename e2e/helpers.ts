import { expect, type Browser, type Page } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import postgres from 'postgres';
import { TEST_DATABASE_URL } from '../tests/support/test-db';

type Who = { steamId: string; name: string; superAdmin?: boolean };

/** Starts RNG's sign-in, which lands on the mock G5API's form (scripts/g5api-mock.ts). */
async function openSignIn(page: Page, next?: string) {
	const q = next ? `?next=${encodeURIComponent(next)}` : '';
	await page.goto(`/g5api/connect${q}`);
}

/** Waits for the mock G5API's form, signs in on it, and waits to be back on RNG. */
export async function submitSignIn(page: Page, who: Who) {
	await expect(page.getByRole('heading', { name: 'Mock G5API sign-in' })).toBeVisible();
	const mock = new URL(page.url()).origin;
	await page.getByLabel('SteamID64').fill(who.steamId);
	await page.getByLabel('Name', { exact: true }).fill(who.name);
	await page.getByLabel('Super admin').setChecked(who.superAdmin ?? false);
	await page.getByRole('button', { name: 'Sign in to G5API' }).click();
	await page.waitForURL((url) => url.origin !== mock);
}

export async function signInAs(page: Page, who: Who, next?: string) {
	await openSignIn(page, next);
	await submitSignIn(page, who);
}

/**
 * Takes `who` off the mock G5API's allowlist by being refused a sign-in in `page`, and returns
 * RNG's answer to the refused sign-in. Signing in as them again allows them.
 */
export async function refuseSignIn(page: Page, who: Who) {
	await openSignIn(page);
	await expect(page.getByRole('heading', { name: 'Mock G5API sign-in' })).toBeVisible();
	await page.getByLabel('SteamID64').fill(who.steamId);
	const answer = page.waitForResponse((r) => r.url().includes('loginError=not_allowed'));
	await page.getByRole('button', { name: 'Refuse (not on the allowlist)' }).click();
	return answer;
}

/** A fresh browser context (own cookies) signed in as `who`. */
export async function playerPage(browser: Browser, who: Who) {
	const ctx = await browser.newContext();
	const page = await ctx.newPage();
	await signInAs(page, who);
	return page;
}

/** Removes every lobby, so each test starts with nobody in one. */
export async function resetLobbies() {
	const sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
	try {
		await sql`delete from lobbies`;
	} finally {
		await sql.end();
	}
}

/** Forget which servers site admins offered to lobbies (game_servers). */
export async function resetServers() {
	const sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
	try {
		await sql`delete from game_servers`;
	} finally {
		await sql.end();
	}
}

/** Admin creates a lobby with the given settings, then everyone else joins as players. */
export async function lobbyWith(
	browser: Browser,
	size: number,
	mode: 'random' | 'draft',
	others: Who[],
	pickOrder: 'alternate' | 'snake' = 'alternate'
) {
	const admin = await playerPage(browser, E2E.admin);
	await admin.goto('/');
	await admin.getByRole('button', { name: 'Create a lobby' }).click();
	await expect(admin.getByTestId('live-indicator')).toHaveAttribute('data-connected', 'true');
	const code = (await admin.getByTestId('lobby-code').textContent())!.trim();
	await admin.getByLabel('Team size').selectOption(String(size));
	await admin.getByLabel('Teams').selectOption(mode);
	await admin.getByLabel('Pick order').selectOption(pickOrder);
	await admin.getByRole('button', { name: 'Save settings' }).click();
	await expect(admin.getByTestId('team-format')).toHaveText(`${size}v${size}`);

	const pages: Record<string, Page> = {};
	for (const who of others) {
		const p = await playerPage(browser, who);
		await p.goto(`/lobby/${code}`);
		await p.getByRole('button', { name: 'Join as player' }).click();
		await expect(p.getByTestId('live-indicator')).toHaveAttribute('data-connected', 'true');
		pages[who.name] = p;
	}
	await expect(admin.getByText(`Players ${size * 2}/${size * 2}`)).toBeVisible();
	return { admin, code, pages };
}
