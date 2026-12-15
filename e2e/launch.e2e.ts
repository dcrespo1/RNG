import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { connectG5, lobbyWith, playerPage, resetLobbies } from './helpers';

test.beforeEach(resetLobbies);

// Prism serves the spec's examples: one server (id 0, named "string"), team id 12, match id 42.
const MOCK_SERVER = 'string';

async function setServer(page: Page, enabled: boolean) {
	await page.goto('/admin/servers');
	if (await page.getByRole('link', { name: 'Connect to G5API' }).isVisible()) {
		await connectG5(page, E2E.admin.steamId);
		await expect(page).toHaveURL(/\/admin\/servers$/);
	}
	const row = page.getByTestId('server-0');
	const toggle = row.getByRole('button', { name: new RegExp(`^(Enable|Disable) ${MOCK_SERVER}$`) });
	if ((await toggle.getAttribute('aria-label'))!.startsWith(enabled ? 'Enable' : 'Disable')) {
		await toggle.click();
	}
	await expect(
		row.getByRole('button', { name: `${enabled ? 'Disable' : 'Enable'} ${MOCK_SERVER}` })
	).toBeVisible();
}

async function readyLobby(browser: import('@playwright/test').Browser) {
	const { admin, pages } = await lobbyWith(browser, 2, 'random', [E2E.member, E2E.carl, E2E.dana]);
	await admin.getByRole('button', { name: 'Shuffle teams' }).click();
	await admin.getByRole('button', { name: 'Lock teams' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Teams');
	await admin.getByRole('button', { name: 'Continue to maps' }).click();
	await admin.getByRole('button', { name: 'Choose Nuke' }).click();
	await admin.getByRole('button', { name: 'Confirm maps' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Ready');
	return { admin, bob: pages[E2E.member.name] };
}

test('G5API calls need the member to connect with their own Steam account', async ({ browser }) => {
	const admin = await playerPage(browser, E2E.admin);
	await admin.goto('/admin/servers');
	await expect(admin.getByTestId('g5-connection')).toContainText('Sign into G5API with Steam');
	await expect(admin.getByTestId('server-0')).toHaveCount(0);

	// Signed into G5API as someone else: refused, nothing listed.
	await connectG5(admin, E2E.member.steamId);
	await expect(admin.getByRole('heading', { name: 'Wrong Steam account' })).toBeVisible();
	await admin.goto('/admin/servers');
	await expect(admin.getByTestId('g5-connection')).toContainText('not your Steam account');
	await expect(admin.getByTestId('server-0')).toHaveCount(0);

	// The right account: back on the page it started from, acting as themself.
	await connectG5(admin, E2E.admin.steamId);
	await expect(admin).toHaveURL(/\/admin\/servers$/);
	await expect(admin.getByTestId('g5-connection')).toContainText('Acting in G5API as');
	await expect(admin.getByTestId('server-0')).toBeVisible();
});

test('site admins choose which G5API servers lobbies may use', async ({ browser }) => {
	const admin = await playerPage(browser, E2E.admin);
	await setServer(admin, true);
	await admin.reload();
	await expect(admin.getByTestId('server-0')).toContainText('#0');
	await setServer(admin, false);

	const bob = await playerPage(browser, E2E.member);
	expect((await bob.goto('/admin/servers'))?.status()).toBe(403);
});

test('launch: the error is shown to everyone and the lobby stays ready; a retry launches', async ({
	browser
}) => {
	const siteAdmin = await playerPage(browser, E2E.admin);
	await setServer(siteAdmin, true);
	const { admin, bob } = await readyLobby(browser);

	// Launching runs as the lobby admin's own G5API account: they connect first.
	await expect(admin.getByTestId('launch')).toBeVisible();
	await expect(admin.getByLabel('Server')).toHaveCount(0);
	const lobbyUrl = admin.url();
	await connectG5(admin, E2E.admin.steamId);
	await expect(admin).toHaveURL(lobbyUrl);
	await expect(admin.getByLabel('Server')).toContainText(MOCK_SERVER);
	await expect(bob.getByTestId('launch')).toContainText('Waiting for the lobby admin');

	// Disabled after the admin loaded the page: refused before anything is sent to G5API.
	await setServer(siteAdmin, false);
	await admin.getByRole('button', { name: 'Launch match' }).click();
	await expect(admin.getByRole('alert')).toContainText('That server is not enabled for lobbies.');
	await expect(admin.getByTestId('lobby-state')).toHaveText('Ready');

	// A server enabled here but that G5API doesn't list as available: G5API's answer fails the
	// launch, and everyone in the lobby sees why.
	const post = (path: string, form: Record<string, string>) =>
		admin.request.post(path, {
			form,
			headers: { origin: new URL(admin.url()).origin, 'x-sveltekit-action': 'true' }
		});
	await post('/admin/servers?/toggle', { id: '5', name: 'Ghost', enabled: 'true' });
	await post(`${new URL(admin.url()).pathname}?/launch`, { serverId: '5' });
	const message = 'That server is in use or no longer available in G5API.';
	await expect(admin.getByTestId('launch-error')).toContainText(message);
	await expect(bob.getByTestId('launch-error')).toContainText(message);
	await expect(bob.getByTestId('lobby-state')).toHaveText('Ready');

	// Re-enabled: the retry goes through the mock G5API, which validates every request.
	await setServer(siteAdmin, true);
	await admin.reload();
	await admin.getByRole('button', { name: 'Launch match' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Launched');
	await expect(admin.getByTestId('match-id')).toHaveText('#42');
	// Everyone sees it live; nobody can change the lobby any more.
	await expect(bob.getByTestId('lobby-state')).toHaveText('Launched');
	await expect(bob.getByTestId('launch')).toContainText('Match launched');
	await expect(admin.getByRole('button', { name: 'Change maps' })).toHaveCount(0);
	await expect(admin.getByTestId('launch-error')).toHaveCount(0);
});
