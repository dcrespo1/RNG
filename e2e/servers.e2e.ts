import { expect, test } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { connectG5, lobbyWith, playerPage, resetLobbies, resetServers } from './helpers';

test.beforeEach(async () => {
	await resetLobbies();
	await resetServers();
});

// Prism serves the spec's examples: one server (id 0, named "string", owned by user 0, which is
// the mock's G5API user id), and POST /servers answers id 0. Prism also checks every request
// body against openapi.yaml, so a malformed registration fails here.

test('site admins register a server in G5API, check it, and edit it', async ({ browser }) => {
	const admin = await playerPage(browser, E2E.admin);
	await admin.goto('/admin/servers/new');
	await expect(admin.getByRole('textbox', { name: 'Name' })).toHaveCount(0);
	await connectG5(admin, E2E.admin.steamId);
	await expect(admin).toHaveURL(/\/admin\/servers\/new$/);

	// Bad input is caught before G5API, and the form keeps what was typed.
	await admin.getByLabel('Name').fill('Homelab');
	await admin.getByLabel('Address').fill('10.0.0.5:27015');
	await admin.getByLabel('RCON password').fill('hunter2');
	await admin.getByLabel('Offer it to lobbies right away').uncheck();
	await admin.getByRole('button', { name: 'Register server' }).click();
	await expect(admin.getByRole('alert')).toContainText('without a port');
	await expect(admin.getByLabel('Name')).toHaveValue('Homelab');

	await admin.getByLabel('Address').fill('10.0.0.5');
	await admin.getByRole('button', { name: 'Register server' }).click();
	await expect(admin).toHaveURL(/\/admin\/servers\?registered=0$/);
	await expect(admin.getByTestId('registered')).toContainText('Server #0 registered.');

	// Owned by this G5API account: it can be pinged over RCON and edited. (Pressing Check isn't
	// tested here: the spec requires server ids >= 1 on that path and Prism's example id is 0. The
	// 200/408/412 answers are covered in servers/service.db.spec.ts.)
	const row = admin.getByTestId('server-0');
	await expect(row.getByRole('button', { name: 'Check string' })).toBeVisible();

	await row.getByRole('link', { name: 'Edit string' }).click();
	await expect(admin).toHaveURL(/\/admin\/servers\/0$/);
	await expect(admin.getByLabel('RCON password')).toHaveValue('');
	await admin.getByLabel('Name').fill('Renamed');
	await admin.getByLabel('Port', { exact: true }).fill('27015'); // Prism's example port is 0
	await admin.getByRole('button', { name: 'Save' }).click();
	await expect(admin).toHaveURL(/\/admin\/servers$/);
});

test('the lobby shows which offered servers are free', async ({ browser }) => {
	const { admin, pages } = await lobbyWith(browser, 2, 'random', [E2E.member, E2E.carl, E2E.dana]);
	const bob = pages[E2E.member.name];

	// Nothing offered yet.
	await expect(admin.getByTestId('server-status')).toContainText('No server is offered');

	// A site admin offers Prism's server.
	const site = await playerPage(browser, E2E.admin);
	await site.goto('/admin/servers');
	if (await site.getByRole('link', { name: 'Connect to G5API' }).isVisible()) {
		await connectG5(site, E2E.admin.steamId);
	}
	const toggle = site.getByTestId('server-0').getByRole('button', { name: /^(Enable|Disable) / });
	if ((await toggle.getAttribute('aria-label'))!.startsWith('Enable')) await toggle.click();
	await expect(
		site.getByTestId('server-0').getByRole('button', { name: /^Disable / })
	).toBeVisible();

	// Bob isn't connected to G5API: the server is listed, but RNG can't ask whether it's free.
	await bob.getByRole('button', { name: 'Refresh' }).click();
	const status = bob.getByTestId('server-status');
	await expect(status.getByTestId('lobby-server-0')).toContainText('Status unknown');
	await expect(status.getByTestId('g5-connection')).toContainText('see which servers are free');

	// Connected, he sees its state in G5API.
	await connectG5(bob, E2E.member.steamId);
	await expect(bob).toHaveURL(/\/lobby\/[A-Z0-9]{6}$/);
	await expect(status.getByTestId('lobby-server-0')).toContainText(/Free|In use/);
	await expect(status.getByTestId('servers-free')).toBeVisible();
});
