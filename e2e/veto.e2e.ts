import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { lobbyWith, resetLobbies } from './helpers';

test.beforeEach(resetLobbies);

/** Posts a veto action directly, bypassing the UI (to prove the server enforces the rules). */
async function postVeto(page: Page, form: Record<string, string>) {
	const res = await page.request.post(`${page.url()}?/veto`, {
		form,
		headers: { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' }
	});
	return res.text();
}

async function setFormat(admin: Page, opts: { series?: 'bo1' | 'bo3'; wingman?: boolean }) {
	if (opts.series) await admin.getByLabel('Series').selectOption(opts.series);
	await admin.getByLabel('Map selection').selectOption('veto');
	if (opts.wingman) await admin.getByLabel('Wingman').check();
	await admin.getByRole('button', { name: 'Save format' }).click();
	await expect(admin.getByTestId('match-format')).toContainText('Map veto');
	await admin.getByRole('button', { name: 'Continue to maps' }).click();
	await expect(admin.getByTestId('veto-start')).toBeVisible();
	await admin.getByRole('button', { name: 'Start veto' }).click();
	await expect(admin.getByTestId('veto-board')).toBeVisible();
}

test('captains BO3 veto: documented order, live for everyone, refresh restores the board', async ({
	browser
}) => {
	const { admin, pages } = await lobbyWith(browser, 2, 'draft', [E2E.member, E2E.carl, E2E.dana]);
	await admin.getByRole('button', { name: `Make captain ${E2E.member.name}` }).click();
	await admin.getByRole('button', { name: `Make captain ${E2E.carl.name}` }).click();
	await admin.getByRole('button', { name: 'Start draft' }).click();
	const caps = [pages[E2E.member.name], pages[E2E.carl.name]];
	await expect(async () => {
		const pickers = await Promise.all(
			caps.map((c) => c.getByRole('button', { name: `Pick ${E2E.dana.name}` }).count())
		);
		expect(pickers.reduce((a, b) => a + b)).toBe(1);
	}).toPass({ timeout: 5000 });
	for (const c of caps) {
		const btn = c.getByRole('button', { name: `Pick ${E2E.dana.name}` });
		if (await btn.count()) await btn.click();
	}
	await expect(admin.getByTestId('draft-status')).toHaveText('Draft complete.');
	await setFormat(admin, { series: 'bo3' });

	// Whoever's page says "You're the captain" is Team A (won the coin flip).
	let a = caps[0];
	await expect(async () => {
		const hints = await Promise.all(caps.map((c) => c.getByTestId('veto-hint').textContent()));
		expect(hints.filter((h) => h?.includes("You're the captain"))).toHaveLength(1);
		a = hints[0]!.includes("You're the captain") ? caps[0] : caps[1];
	}).toPass({ timeout: 5000 });
	const b = a === caps[0] ? caps[1] : caps[0];
	const spectatorView = admin; // the lobby admin is a non-captain player here

	await expect(a.getByTestId('veto-action')).toHaveText('Ban a map');
	await expect(a.getByTestId('veto-timer')).toHaveText(/^\d+s$/);
	await expect(b.getByRole('button', { name: /^Ban / })).toHaveCount(0);
	await expect(spectatorView.getByRole('button', { name: /^Ban / })).toHaveCount(0);

	// Out of turn, bypassing the UI: refused by the server.
	const ancientId = (await a.getByRole('button', { name: 'Ban Ancient' }).getAttribute('value'))!;
	expect(await postVeto(b, { step: '0', mapId: ancientId })).toContain("It's not your turn.");

	const act = async (who: Page, label: string, button: string) => {
		await expect(who.getByTestId('veto-action')).toHaveText(label);
		await who.getByRole('button', { name: button }).click();
	};
	await act(a, 'Ban a map', 'Ban Ancient');
	await expect(b.getByTestId('veto-map-de_ancient')).toHaveAttribute('data-status', 'ban');
	// Already banned: refused by the server too.
	expect(await postVeto(b, { step: '1', mapId: ancientId })).toContain(
		'That map is already banned or picked.'
	);
	await act(b, 'Ban a map', 'Ban Anubis');
	await act(a, 'Pick map 1', 'Pick Mirage');
	await act(b, 'Choose a starting side on Mirage', 'Start CT');
	await act(b, 'Pick map 2', 'Pick Nuke');
	await act(a, 'Choose a starting side on Nuke', 'Start T');
	await act(a, 'Ban a map', 'Ban Dust II');
	await act(b, 'Ban a map', 'Ban Vertigo');

	// Everyone sees the result live.
	await expect(spectatorView.getByTestId('lobby-state')).toHaveText('Ready', { timeout: 2000 });
	const chosen = spectatorView.getByTestId('chosen-maps');
	await expect(chosen.getByTestId('map-name')).toHaveText(['Mirage', 'Nuke', 'Inferno']);
	await expect(chosen).toContainText('starts CT');
	await expect(chosen).toContainText('starts T');
	await expect(chosen).toContainText('Knife for sides');
	await expect(spectatorView.getByTestId('veto-map-de_ancient')).toHaveAttribute(
		'data-status',
		'ban'
	);
	await expect(spectatorView.getByTestId('veto-log').locator('li')).toHaveCount(9);

	// A refresh rebuilds the exact board from veto_steps.
	const before = await spectatorView.getByTestId('veto-board').innerText();
	await spectatorView.reload();
	await expect(spectatorView.getByTestId('veto-board')).toBeVisible();
	expect(await spectatorView.getByTestId('veto-board').innerText()).toBe(before);
});

test('random-teams Wingman veto: teams vote for 10 s per step; no votes → random', async ({
	browser
}) => {
	test.setTimeout(90_000);
	const { admin, pages } = await lobbyWith(browser, 2, 'random', [E2E.member, E2E.carl, E2E.dana]);
	await admin.getByRole('button', { name: 'Shuffle teams' }).click();
	await admin.getByRole('button', { name: 'Lock teams' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Teams');
	await setFormat(admin, { wingman: true });

	const all = [admin, ...Object.values(pages)];
	await expect(admin.getByTestId('veto-board').locator('[data-testid^="veto-map-"]')).toHaveCount(
		4
	);
	const hintOf = (p: Page) => p.getByTestId('veto-hint').textContent();
	let voters: Page[] = [];
	await expect(async () => {
		const hints = await Promise.all(all.map(hintOf));
		voters = all.filter((_, i) => hints[i]?.startsWith('Vote now'));
		expect(voters).toHaveLength(2);
	}).toPass({ timeout: 5000 });
	const others = all.filter((p) => !voters.includes(p));
	await expect(others[0].getByRole('button', { name: /^Ban / })).toHaveCount(0);

	// Step 1 (Team A): one changes their mind; both end up on Overpass. The other team sees the tally.
	await voters[0].getByRole('button', { name: 'Ban Nuke' }).click();
	await expect(others[0].getByTestId('veto-map-de_nuke').getByTestId('vote-count')).toHaveText(
		'1 vote'
	);
	await voters[0].getByRole('button', { name: 'Ban Overpass' }).click();
	await voters[1].getByRole('button', { name: 'Ban Overpass' }).click();
	await expect(others[0].getByTestId('veto-map-de_overpass').getByTestId('vote-count')).toHaveText(
		'2 votes'
	);
	await expect(others[0].getByTestId('veto-hint')).toContainText('(2/2 voted)');
	// Voting doesn't end the step early; the timer does.
	await expect(others[0].getByTestId('veto-map-de_overpass')).toHaveAttribute(
		'data-status',
		'ban',
		{ timeout: 12_000 }
	);

	// Step 2 (Team B): nobody votes, so the server picks at random when time runs out.
	await expect(others[0].getByTestId('veto-hint')).toContainText('Vote now');
	await expect(admin.getByTestId('veto-log').locator('li')).toHaveCount(2, { timeout: 12_000 });
	await expect(admin.getByTestId('veto-log').locator('li').nth(1)).toContainText(
		'random — time ran out'
	);

	// Step 3 (Team A): a single vote decides.
	const left = await admin
		.locator('[data-testid^="veto-map-"][data-status="open"]')
		.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!.replace('veto-map-', '')));
	expect(left).toHaveLength(2);
	const names: Record<string, string> = {
		de_inferno: 'Inferno',
		de_nuke: 'Nuke',
		de_vertigo: 'Vertigo'
	};
	await voters[1].getByRole('button', { name: `Ban ${names[left[0]]}` }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Ready', { timeout: 12_000 });
	await expect(admin.getByTestId('veto-log').locator('li').nth(2)).toContainText('(team vote)');
	await expect(admin.getByTestId('chosen-maps').getByTestId('map-name')).toHaveText([
		names[left[1]]
	]);
	await expect(admin.getByTestId('chosen-maps')).toContainText('Knife for sides');
});
