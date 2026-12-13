import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { playerPage, resetLobbies } from './helpers';

test.beforeEach(resetLobbies);

type Who = { steamId: string; name: string };

/** Admin creates a lobby with the given settings, then everyone else joins as players. */
async function lobbyWith(
	browser: import('@playwright/test').Browser,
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
	await admin.getByRole('button', { name: 'Save' }).click();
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

const teamNames = (page: Page, t: 1 | 2) => page.getByTestId(`team-${t}`).getByTestId('member');

test('random teams: shuffle, re-roll, lock, rename and reset, all live', async ({ browser }) => {
	const { admin, pages } = await lobbyWith(browser, 2, 'random', [E2E.member, E2E.carl, E2E.dana]);
	const bob = pages[E2E.member.name];

	await admin.getByRole('button', { name: 'Shuffle teams' }).click();
	await expect(teamNames(admin, 1)).toHaveCount(2);
	await expect(teamNames(admin, 2)).toHaveCount(2);
	await expect(teamNames(bob, 1)).toHaveCount(2, { timeout: 1000 });

	// Re-roll always changes the split.
	const before = (await teamNames(admin, 1).allTextContents()).sort().join();
	await admin.getByRole('button', { name: 'Re-roll' }).click();
	await expect
		.poll(async () => (await teamNames(admin, 1).allTextContents()).sort().join())
		.not.toBe(before);

	await admin.getByRole('button', { name: 'Lock teams' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Teams');
	await expect(bob.getByTestId('lobby-state')).toHaveText('Teams', { timeout: 1000 });
	await expect(admin.getByRole('button', { name: 'Re-roll' })).toHaveCount(0);

	await admin.getByLabel('Name of team 1').fill('Monkeys');
	await admin.getByRole('button', { name: 'Rename' }).first().click();
	await expect(bob.getByTestId('team-name-1')).toHaveText('Monkeys', { timeout: 1000 });
	// Non-admins see names but can't edit them.
	await expect(bob.getByLabel('Name of team 1')).toHaveCount(0);

	admin.once('dialog', (d) => d.accept());
	await admin.getByRole('button', { name: 'Reset to setup' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Setup');
	await expect(bob.getByTestId('team-1')).toHaveCount(0, { timeout: 1000 });
	await expect(admin.getByRole('button', { name: 'Shuffle teams' })).toBeVisible();
});

test('captains draft: coin flip, only the captain on the clock can pick, last pick is automatic', async ({
	browser
}) => {
	const { admin, pages } = await lobbyWith(browser, 3, 'draft', [
		E2E.member,
		E2E.carl,
		E2E.dana,
		E2E.erin,
		E2E.frank
	]);
	await expect(admin.getByTestId('setup-hint')).toContainText('Choose two captains (0/2)');
	await admin.getByRole('button', { name: `Make captain ${E2E.member.name}` }).click();
	await admin.getByRole('button', { name: `Make captain ${E2E.carl.name}` }).click();
	// Two captains max: no more "Make captain" buttons.
	await expect(admin.getByRole('button', { name: /^Make captain/ })).toHaveCount(0);
	await admin.getByRole('button', { name: 'Start draft' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Teams');

	const captains = { 1: pages[E2E.member.name], 2: pages[E2E.carl.name] };
	await expect(captains[1].getByTestId('team-name-1')).toHaveText(`team_${E2E.member.name}`);
	await expect(captains[1].getByTestId('team-name-2')).toHaveText(`team_${E2E.carl.name}`);

	// Work out who won the coin flip from what the captains see.
	await expect(captains[1].getByTestId('draft-status')).toBeVisible({ timeout: 1000 });
	const firstIsOne = (await captains[1].getByTestId('draft-status').textContent())!.includes(
		'Your pick!'
	);
	const onClock = firstIsOne ? captains[1] : captains[2];
	const waiting = firstIsOne ? captains[2] : captains[1];
	await expect(waiting.getByTestId('draft-status')).toContainText('is picking');
	await expect(waiting.getByRole('button', { name: /^Pick / })).toHaveCount(0);
	await expect(onClock.getByRole('button', { name: /^Pick / })).toHaveCount(4);

	// The server refuses an out-of-turn pick even if the UI is bypassed.
	const res = await waiting.request.post(`${waiting.url()}?/pick`, {
		form: { steamId: E2E.dana.steamId },
		headers: { origin: new URL(waiting.url()).origin, 'x-sveltekit-action': 'true' }
	});
	expect(await res.text()).toContain("It's not your turn to pick.");

	// Alternate: first captain, second captain, first captain; the last player is auto-assigned.
	await onClock.getByRole('button', { name: `Pick ${E2E.dana.name}` }).click();
	await expect(waiting.getByTestId('draft-status')).toContainText('Your pick!', { timeout: 1000 });
	await waiting.getByRole('button', { name: `Pick ${E2E.erin.name}` }).click();
	await expect(onClock.getByTestId('draft-status')).toContainText('Your pick!', { timeout: 1000 });
	await onClock.getByRole('button', { name: `Pick ${E2E.frank.name}` }).click();

	await expect(admin.getByTestId('draft-status')).toHaveText('Draft complete.');
	await expect(teamNames(admin, 1)).toHaveCount(3);
	await expect(teamNames(admin, 2)).toHaveCount(3);
	await expect(admin.getByTestId('pool')).toHaveCount(0);
});
