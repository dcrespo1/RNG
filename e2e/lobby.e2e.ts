import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { playerPage, resetLobbies, submitSignIn } from './helpers';

test.beforeEach(resetLobbies);

async function createLobby(page: Page) {
	await page.goto('/');
	await page.getByRole('button', { name: 'Create a lobby' }).click();
	await expect(page).toHaveURL(/\/lobby\/[A-Z2-9]{6}$/);
	await expect(page.getByTestId('live-indicator')).toHaveAttribute('data-connected', 'true');
	return (await page.getByTestId('lobby-code').textContent())!.trim();
}

async function joinByCode(page: Page, code: string) {
	await page.goto('/');
	await page.getByLabel('Lobby code').fill(code.toLowerCase());
	await page.getByRole('button', { name: 'Join' }).click();
	await expect(page).toHaveURL(new RegExp(`/lobby/${code}$`));
}

const members = (page: Page) => page.getByTestId('member');

test('create, share and join by code; both see each other live within 1s', async ({ browser }) => {
	const admin = await playerPage(browser, E2E.admin);
	const code = await createLobby(admin);
	expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
	await expect(members(admin)).toHaveText([E2E.admin.name]);

	const bob = await playerPage(browser, E2E.member);
	await joinByCode(bob, code);
	await expect(members(bob)).toHaveText([E2E.admin.name, E2E.member.name]);
	// No reload on the admin's side: the SSE update must arrive within a second.
	await expect(members(admin)).toHaveText([E2E.admin.name, E2E.member.name], { timeout: 1000 });

	// Leaving shows up live too.
	await bob.getByRole('button', { name: 'Leave lobby' }).click();
	await expect(bob).toHaveURL('/');
	await expect(members(admin)).toHaveText([E2E.admin.name], { timeout: 1000 });
});

test('a share link works for a signed-out player (sign in, then back to the lobby)', async ({
	browser
}) => {
	const admin = await playerPage(browser, E2E.admin);
	const code = await createLobby(admin);

	const ctx = await browser.newContext();
	const carl = await ctx.newPage();
	await carl.goto(`/lobby/${code}`);
	await expect(carl).toHaveURL(`/?next=${encodeURIComponent(`/lobby/${code}`)}`);
	await expect(carl.getByRole('link', { name: 'Sign in through Steam' })).toHaveAttribute(
		'href',
		`/g5api/connect?next=${encodeURIComponent(`/lobby/${code}`)}`
	);
	await carl.getByRole('link', { name: 'Sign in through Steam' }).click();
	await submitSignIn(carl, E2E.carl);
	await expect(carl).toHaveURL(`/lobby/${code}`);
	await carl.getByRole('button', { name: 'Join as player' }).click();
	await expect(members(admin)).toHaveText([E2E.admin.name, E2E.carl.name], { timeout: 1000 });
});

test('a full lobby, a cancelled lobby and a bad code each show a clear error', async ({
	browser
}) => {
	const admin = await playerPage(browser, E2E.admin);
	const code = await createLobby(admin);

	// Shrink to 2v2 with no spectators: 4 places.
	await admin.getByLabel('Team size').selectOption('2');
	await admin.getByLabel('Spectator slots').fill('0');
	await admin.getByRole('button', { name: 'Save settings' }).click();
	await expect(admin.getByTestId('team-format')).toHaveText('2v2');

	for (const who of [E2E.member, E2E.carl, E2E.dana])
		await joinByCode(await playerPage(browser, who), code);
	await expect(members(admin)).toHaveCount(4);

	const erin = await playerPage(browser, E2E.erin);
	await erin.getByLabel('Lobby code').fill(code);
	await erin.getByRole('button', { name: 'Join' }).click();
	await expect(erin.getByRole('alert')).toHaveText('This lobby is full.');
	await erin.goto(`/lobby/${code}`);
	await expect(erin.getByText('This lobby is full.')).toBeVisible();

	// Bad codes.
	await erin.goto('/');
	await erin.getByLabel('Lobby code').fill('nope');
	await erin.getByRole('button', { name: 'Join' }).click();
	await expect(erin.getByRole('alert')).toHaveText('Lobby codes are 6 letters and digits.');
	await erin.getByLabel('Lobby code').fill('ZZZZZZ');
	await erin.getByRole('button', { name: 'Join' }).click();
	await expect(erin.getByRole('alert')).toHaveText('No lobby with that code.');
	const res = await erin.goto('/lobby/ZZZZZZ');
	expect(res?.status()).toBe(404);

	// Cancel: everyone sees it live, and the code no longer takes players.
	admin.once('dialog', (d) => d.accept());
	await admin.getByRole('button', { name: 'Cancel lobby' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Cancelled');
	await erin.goto('/');
	await erin.getByLabel('Lobby code').fill(code);
	await erin.getByRole('button', { name: 'Join' }).click();
	await expect(erin.getByRole('alert')).toHaveText('This lobby was cancelled.');
});

test('the lobby admin kicks a player, who sees it live', async ({ browser }) => {
	const admin = await playerPage(browser, E2E.admin);
	const code = await createLobby(admin);
	const bob = await playerPage(browser, E2E.member);
	await joinByCode(bob, code);
	await expect(bob.getByTestId('live-indicator')).toHaveAttribute('data-connected', 'true');

	// Only the lobby admin gets kick buttons.
	await expect(bob.getByRole('button', { name: /^Kick/ })).toHaveCount(0);

	await admin.getByRole('button', { name: `Kick ${E2E.member.name}` }).click();
	await expect(members(admin)).toHaveText([E2E.admin.name]);
	await expect(bob.getByText('You were removed from this lobby.')).toBeVisible({ timeout: 1000 });
	await expect(bob.getByRole('button', { name: 'Join as player' })).toBeVisible();
});

test('settings and role switches show up live, and only the lobby admin sees settings', async ({
	browser
}) => {
	const admin = await playerPage(browser, E2E.admin);
	const code = await createLobby(admin);
	const bob = await playerPage(browser, E2E.member);
	await joinByCode(bob, code);
	await expect(bob.getByRole('heading', { name: 'Lobby admin' })).toHaveCount(0);

	await admin.getByLabel('Team size').selectOption('3');
	await admin.getByRole('button', { name: 'Save settings' }).click();
	await expect(bob.getByTestId('team-format')).toHaveText('3v3', { timeout: 1000 });

	await bob.getByRole('button', { name: 'Switch to spectator' }).click();
	await expect(admin.getByTestId('spectators').getByTestId('member')).toHaveText(
		[E2E.member.name],
		{
			timeout: 1000
		}
	);
});
