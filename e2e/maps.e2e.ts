import { expect, test, type Page } from '@playwright/test';
import { E2E } from '../tests/support/e2e-fixtures';
import { lobbyWith, playerPage, resetLobbies } from './helpers';

test.beforeEach(resetLobbies);

// A real 1×1 PNG, so the browser can render it.
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
);

async function toMaps(admin: Page, series: 'bo1' | 'bo3') {
	await admin.getByRole('button', { name: 'Shuffle teams' }).click();
	await admin.getByRole('button', { name: 'Lock teams' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Teams');
	await admin.getByLabel('Series').selectOption(series);
	await admin.getByRole('button', { name: 'Save format' }).click();
	await expect(admin.getByTestId('match-format')).toContainText(series.toUpperCase());
	await admin.getByRole('button', { name: 'Continue to maps' }).click();
	await expect(admin.getByTestId('lobby-state')).toHaveText('Maps');
}

test('fixed BO3: the lobby admin picks 3 maps on screenshot cards; everyone sees them live', async ({
	browser
}) => {
	const { admin, pages } = await lobbyWith(browser, 2, 'random', [E2E.member, E2E.carl, E2E.dana]);
	const bob = pages[E2E.member.name];
	await toMaps(admin, 'bo3');

	// Bob watches; only the admin can choose.
	await expect(bob.getByTestId('map-picker')).toContainText('The lobby admin is choosing the maps');
	await expect(bob.getByRole('button', { name: /^Choose / })).toHaveCount(0);

	// 7 active 5v5 maps are offered, each with its name.
	await expect(admin.getByRole('button', { name: /^Choose / })).toHaveCount(7);
	const confirm = admin.getByRole('button', { name: 'Confirm maps' });
	await expect(confirm).toBeDisabled();
	await admin.getByRole('button', { name: 'Choose Nuke' }).click();
	await admin.getByRole('button', { name: 'Choose Ancient' }).click();
	await admin.getByRole('button', { name: 'Choose Mirage' }).click();
	await expect(admin.getByTestId('map-card-de_ancient')).toContainText('Map 2');
	// Unselecting renumbers.
	await admin.getByRole('button', { name: 'Choose Nuke' }).click();
	await expect(admin.getByTestId('map-card-de_ancient')).toContainText('Map 1');
	await admin.getByRole('button', { name: 'Choose Nuke' }).click();
	await expect(admin.getByTestId('map-card-de_nuke')).toContainText('Map 3');
	await confirm.click();

	await expect(admin.getByTestId('lobby-state')).toHaveText('Ready');
	const chosen = bob.getByTestId('chosen-maps').getByTestId('map-name');
	await expect(chosen).toHaveText(['Ancient', 'Mirage', 'Nuke'], { timeout: 1000 });
	await expect(bob.getByTestId('chosen-maps')).toContainText('Knife for sides');

	await admin.getByRole('button', { name: 'Change maps' }).click();
	await expect(bob.getByTestId('lobby-state')).toHaveText('Maps', { timeout: 1000 });
	await expect(bob.getByTestId('chosen-maps')).toHaveCount(0);
});

test('site admin manages the pool: deactivate, reorder and upload a screenshot', async ({
	browser
}) => {
	const admin = await playerPage(browser, E2E.admin);
	await admin.goto('/admin/maps');
	const rows = admin.locator('[data-testid^="pool-row-"]');
	const firstTwo = async () =>
		await rows.evaluateAll((r) => r.slice(0, 2).map((e) => e.dataset.testid));

	// Reorder: Anubis up, then back.
	expect(await firstTwo()).toEqual(['pool-row-de_ancient', 'pool-row-de_anubis']);
	await admin.getByRole('button', { name: 'Move Anubis up' }).click();
	await expect.poll(firstTwo).toEqual(['pool-row-de_anubis', 'pool-row-de_ancient']);
	await admin.getByRole('button', { name: 'Move Anubis down' }).click();
	await expect.poll(firstTwo).toEqual(['pool-row-de_ancient', 'pool-row-de_anubis']);

	// Screenshot: shown on the card and served as an image.
	const mirage = admin.getByTestId('pool-row-de_mirage');
	await expect(mirage.getByTestId('map-fallback')).toBeVisible();
	await expect(admin.getByTestId('image-source-de_mirage')).toHaveText('No screenshot');
	// Imports are switched off in E2E (no network), so there are no import buttons.
	await expect(admin.getByRole('button', { name: 'Import missing images' })).toHaveCount(0);
	await mirage
		.getByLabel('Screenshot for Mirage', { exact: true })
		.setInputFiles({ name: 'mirage.png', mimeType: 'image/png', buffer: PNG });
	await mirage.getByRole('button', { name: 'Upload screenshot for Mirage' }).click();
	const img = mirage.locator('img');
	await expect(img).toHaveAttribute('src', /^\/map-images\/de_mirage\?v=\d+$/);
	const res = await admin.request.get((await img.getAttribute('src'))!);
	// Stored and served as a resized WebP, whatever was uploaded.
	expect(res.headers()['content-type']).toBe('image/webp');
	expect((await res.body()).subarray(0, 4).toString()).toBe('RIFF');
	await expect(admin.getByTestId('image-source-de_mirage')).toHaveText('Uploaded screenshot');

	// Non-images are refused.
	await mirage
		.getByLabel('Screenshot for Mirage', { exact: true })
		.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('<svg/>') });
	await mirage.getByRole('button', { name: 'Upload screenshot for Mirage' }).click();
	await expect(admin.getByRole('alert')).toHaveText('Screenshots must be PNG, JPEG or WebP.');

	// Deactivate Dust II: it disappears from a lobby's picker.
	await admin.getByLabel('Dust II in 5v5 pool').uncheck();
	await admin.getByRole('button', { name: 'Save Dust II' }).click();
	await expect(admin.getByLabel('Dust II in 5v5 pool')).not.toBeChecked();

	await admin.close();
	const { admin: lobbyAdmin } = await lobbyWith(browser, 2, 'random', [
		E2E.member,
		E2E.carl,
		E2E.dana
	]);
	await toMaps(lobbyAdmin, 'bo1');
	await expect(lobbyAdmin.getByRole('button', { name: /^Choose / })).toHaveCount(6);
	await expect(lobbyAdmin.getByRole('button', { name: 'Choose Dust II' })).toHaveCount(0);
	await expect(lobbyAdmin.getByTestId('map-card-de_mirage').locator('img')).toBeVisible();

	// Restore the pool for other tests, several rows at once with "Save all".
	await lobbyAdmin.goto('/admin/maps');
	await expect(lobbyAdmin.getByTestId('save-all-bar')).toHaveCount(0);
	await lobbyAdmin.getByLabel('Dust II in 5v5 pool').check();
	await lobbyAdmin.getByLabel('Train in 5v5 pool').check();
	const bar = lobbyAdmin.getByTestId('save-all-bar');
	await expect(bar).toContainText('2 unsaved changes');
	await expect(bar).toContainText('5v5 pool: 8 maps (the standard veto needs 7)');
	await lobbyAdmin.getByLabel('Train in 5v5 pool').uncheck();
	await expect(bar).toContainText('1 unsaved change ·');
	await lobbyAdmin.getByLabel('Train in Wingman pool').check();
	await bar.getByRole('button', { name: 'Save all' }).click();
	await expect(bar).toHaveCount(0);
	await lobbyAdmin.reload();
	await expect(lobbyAdmin.getByLabel('Dust II in 5v5 pool')).toBeChecked();
	await expect(lobbyAdmin.getByLabel('Train in Wingman pool')).toBeChecked();
	// Discard drops unsaved edits.
	await lobbyAdmin.getByLabel('Train in Wingman pool').uncheck();
	await lobbyAdmin.getByTestId('save-all-bar').getByRole('button', { name: 'Discard' }).click();
	await expect(lobbyAdmin.getByLabel('Train in Wingman pool')).toBeChecked();
	await lobbyAdmin.getByLabel('Train in Wingman pool').uncheck();
	await lobbyAdmin.getByRole('button', { name: 'Save Train' }).click();
	await expect(lobbyAdmin.getByTestId('save-all-bar')).toHaveCount(0);
	const row = lobbyAdmin.getByTestId('pool-row-de_mirage');
	await row.getByRole('button', { name: 'Remove screenshot' }).click();
	await expect(row.getByTestId('map-fallback')).toBeVisible();
});

test('members cannot open the map pool page', async ({ browser }) => {
	const bob = await playerPage(browser, E2E.member);
	expect((await bob.goto('/admin/maps'))?.status()).toBe(403);
});
