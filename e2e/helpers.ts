import type { Page } from '@playwright/test';

/** Signs in through the test-only Steam stub (NODE_ENV=test). */
export function signInAs(page: Page, who: { steamId: string; name: string }) {
	return page.goto(
		`/auth/steam/test-login?steamid=${who.steamId}&name=${encodeURIComponent(who.name)}`
	);
}
