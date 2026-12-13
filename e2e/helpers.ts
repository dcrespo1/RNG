import type { Browser, Page } from '@playwright/test';
import postgres from 'postgres';
import { TEST_DATABASE_URL } from '../tests/support/test-db';

type Who = { steamId: string; name: string };

/** Signs in through the test-only Steam stub (NODE_ENV=test). */
export function signInAs(page: Page, who: Who, next?: string) {
	const q = new URLSearchParams({ steamid: who.steamId, name: who.name });
	if (next) q.set('next', next);
	return page.goto(`/auth/steam/test-login?${q}`);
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
