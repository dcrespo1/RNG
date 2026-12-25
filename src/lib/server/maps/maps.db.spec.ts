// Map pool service and the lobby's map flow, on a real Postgres.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/client';
import { maps, users } from '../db/schema';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import {
	addMap,
	deleteMap,
	getMapIcon,
	getMapImage,
	importMapImages,
	listMaps,
	moveMap,
	seedMapsIfEmpty,
	setMapImage,
	updateMap,
	updateMaps
} from './service';
import { SEED_MAPS } from './seed';
import { MAX_IMAGE_BYTES } from './rules';
import { INDEX_URL } from './cs2-map-icons';
import sharp from 'sharp';
import {
	changeMaps,
	chooseFixedMaps,
	continueToMaps,
	createLobby,
	draftPick,
	getLobbyById,
	joinLobby,
	lockTeams,
	resetToSetup,
	setCaptain,
	shuffleTeams,
	startDraft,
	updateFormat,
	updateSettings
} from '../lobby/service';

const db = createDb(TEST_DATABASE_URL);
const P = Array.from({ length: 6 }, (_, i) => `765611980000003${String(i).padStart(2, '0')}`);
const ADMIN = P[0];
const solid = (w: number, h: number, r: number) =>
	sharp({ create: { width: w, height: h, channels: 3, background: { r, g: 80, b: 40 } } })
		.png()
		.toBuffer()
		.then((b) => new Uint8Array(b));
let PNG: Uint8Array;
const WEBP = [0x52, 0x49, 0x46, 0x46]; // "RIFF"
const isWebp = (b: Uint8Array) => WEBP.every((x, i) => b[i] === x);
const dims = async (b: Uint8Array) => {
	const m = await sharp(b).metadata();
	return [m.width, m.height];
};

beforeAll(async () => {
	PNG = await solid(1920, 1080, 200);
});
beforeEach(async () => {
	await truncateAll(db.$client);
	await db.insert(users).values(P.map((steamId, i) => ({ steamId, personaName: `P${i}` })));
	await seedMapsIfEmpty(db);
});
afterAll(() => db.$client.end());

function ok<R extends { ok: boolean }>(r: R): Extract<R, { ok: true }> {
	if (!r.ok) throw new Error(JSON.stringify(r));
	return r as Extract<R, { ok: true }>;
}
const idOf = async (name: string) => (await listMaps(db)).find((m) => m.name === name)!.id;
const snap = async (id: string) => (await getLobbyById(db, id))!;

describe('map pool', () => {
	it('seeds once, in order', async () => {
		const pool = await listMaps(db);
		expect(pool.map((m) => m.name)).toEqual(SEED_MAPS.map((m) => m.name));
		expect(pool.filter((m) => m.active)).toHaveLength(7);
		expect(await seedMapsIfEmpty(db)).toBe(0);
	});

	it('adds maps with validation', async () => {
		expect(await addMap(db, { name: 'De Thera', displayName: 'Thera' })).toEqual({
			ok: false,
			error: 'bad_name'
		});
		expect(await addMap(db, { name: 'de_thera', displayName: '' })).toEqual({
			ok: false,
			error: 'bad_display_name'
		});
		ok(await addMap(db, { name: 'DE_THERA', displayName: 'Thera', active: true }));
		expect(await addMap(db, { name: 'de_thera', displayName: 'Thera' })).toEqual({
			ok: false,
			error: 'duplicate'
		});
		const pool = await listMaps(db);
		expect(pool.at(-1)).toMatchObject({ name: 'de_thera', active: true, wingman: false });
	});

	it('toggles pools and renames', async () => {
		const id = await idOf('de_dust2');
		ok(await updateMap(db, id, { active: false, wingman: true, displayName: ' Dust 2 ' }));
		expect((await listMaps(db)).find((m) => m.id === id)).toMatchObject({
			active: false,
			wingman: true,
			displayName: 'Dust 2'
		});
	});

	it('saves several maps at once, all or nothing', async () => {
		const [dust, train] = [await idOf('de_dust2'), await idOf('de_train')];
		const before = await listMaps(db);
		// One bad row (a map that doesn't exist, or an empty name) and nothing is saved.
		const edits = [
			{ id: dust, active: false, wingman: false, displayName: 'Dust II' },
			{ id: train, active: true, wingman: true, displayName: 'Train' }
		];
		expect(await updateMaps(db, [...edits, { id: 9999, active: true }])).toEqual({
			ok: false,
			error: 'not_found'
		});
		expect(await updateMaps(db, [...edits, { id: train, displayName: '  ' }])).toEqual({
			ok: false,
			error: 'bad_display_name'
		});
		expect(await listMaps(db)).toEqual(before);
		ok(await updateMaps(db, edits));
		const after = await listMaps(db);
		expect(after.find((m) => m.id === dust)).toMatchObject({ active: false, wingman: false });
		expect(after.find((m) => m.id === train)).toMatchObject({ active: true, wingman: true });
	});

	it('reorders', async () => {
		const id = await idOf('de_anubis');
		ok(await moveMap(db, id, 'up'));
		expect((await listMaps(db)).slice(0, 2).map((m) => m.name)).toEqual([
			'de_anubis',
			'de_ancient'
		]);
		ok(await moveMap(db, id, 'up')); // already first: no-op
		expect((await listMaps(db))[0].name).toBe('de_anubis');
	});

	it('stores uploads as resized WebP, versions and removes them, refusing non-images and big files', async () => {
		const id = await idOf('de_mirage');
		expect(await setMapImage(db, id, new TextEncoder().encode('<svg/>'))).toEqual({
			ok: false,
			error: 'bad_image'
		});
		const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
		big.set(PNG);
		expect(await setMapImage(db, id, big)).toEqual({ ok: false, error: 'image_too_large' });

		// Right magic bytes but not a real image.
		const fake = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
		expect(await setMapImage(db, id, fake)).toEqual({ ok: false, error: 'bad_image' });

		ok(await setMapImage(db, id, PNG));
		const img = await getMapImage(db, 'de_mirage');
		expect(img?.type).toBe('image/webp');
		expect(isWebp(new Uint8Array(img!.bytes))).toBe(true);
		expect(await dims(new Uint8Array(img!.bytes))).toEqual([1280, 720]);
		expect(img!.bytes.length).toBeLessThan(PNG.length);
		expect(img?.version).toBe(1);
		expect((await listMaps(db)).find((m) => m.id === id)?.imageSource).toBe('upload');

		ok(await setMapImage(db, id, null));
		expect(await getMapImage(db, 'de_mirage')).toBeNull();
		// No screenshot reads as version 0, so cards fall back to the styled placeholder.
		expect((await listMaps(db)).find((m) => m.id === id)?.imageVersion).toBe(0);
		// A new upload gets a fresh version (never reuses a cached URL).
		ok(await setMapImage(db, id, PNG));
		expect((await listMaps(db)).find((m) => m.id === id)?.imageVersion).toBe(3);
	});

	it('deletes unused maps only', async () => {
		ok(await deleteMap(db, await idOf('de_overpass')));
		expect((await listMaps(db)).some((m) => m.name === 'de_overpass')).toBe(false);
	});
});

/** 2v2 random lobby, shuffled and locked. */
async function lockedLobby() {
	const { lobbyId } = ok(await createLobby(db, ADMIN));
	ok(
		await updateSettings(db, lobbyId, ADMIN, (await snap(lobbyId)).version, {
			teamSize: 2,
			spectatorSlots: 0
		})
	);
	for (const p of P.slice(1, 4)) ok(await joinLobby(db, lobbyId, p));
	ok(await shuffleTeams(db, lobbyId, ADMIN));
	ok(await lockTeams(db, lobbyId, ADMIN));
	return lobbyId;
}

describe('cs2-map-icons import', () => {
	const RAW = 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/main';
	/** A fake GitHub: the index lists Mirage and Nuke; Ancient is missing; Nuke's shot 404s. */
	function fakeFetch(calls: string[]) {
		return (async (input: string | URL) => {
			const url = String(input);
			calls.push(url);
			if (url === INDEX_URL) {
				return Response.json({
					count: 3,
					maps: {
						de_mirage: {
							display_name: 'Mirage',
							path: `${RAW}/images/de_mirage.png`,
							thumb_paths: [
								`${RAW}/images/thumbs/de_mirage_1_png.png`,
								`${RAW}/images/thumbs/de_mirage_png.png`
							]
						},
						de_nuke: {
							path: `${RAW}/images/de_nuke.png`,
							thumb_paths: [`${RAW}/images/thumbs/de_nuke_png.png`]
						},
						de_dust2: {
							path: 'https://evil.example/icon.png',
							thumb_paths: ['https://evil.example/shot.png']
						}
					}
				});
			}
			if (url.endsWith('de_nuke_png.png')) return new Response('nope', { status: 404 });
			if (url.startsWith(RAW)) {
				const big = url.includes('/thumbs/');
				return new Response(await solid(big ? 1920 : 512, big ? 1080 : 512, 90));
			}
			throw new Error(`unexpected fetch ${url}`);
		}) as typeof fetch;
	}

	it('imports the main screenshot and emblem, reports misses, and never fetches outside the repo', async () => {
		const calls: string[] = [];
		const r = await importMapImages(db, { mode: 'missing', fetch: fakeFetch(calls) });
		expect(r.imported).toEqual(['de_mirage']);
		expect(r.failed.map((f) => f.name)).toEqual(['de_nuke']);
		expect(r.notFound).toEqual(expect.arrayContaining(['de_ancient', 'de_dust2']));
		expect(calls).toContain(`${RAW}/images/thumbs/de_mirage_png.png`);
		expect(calls).not.toContain(`${RAW}/images/thumbs/de_mirage_1_png.png`);
		expect(calls.every((u) => u.startsWith(RAW + '/'))).toBe(true);

		const img = await getMapImage(db, 'de_mirage');
		expect(img?.type).toBe('image/webp');
		expect(await dims(new Uint8Array(img!.bytes))).toEqual([1280, 720]);
		const icon = await getMapIcon(db, 'de_mirage');
		expect(await dims(new Uint8Array(icon!.bytes))).toEqual([128, 128]);
		const mirage = (await listMaps(db)).find((m) => m.name === 'de_mirage')!;
		expect(mirage).toMatchObject({ imageSource: 'cs2-map-icons', imageVersion: 1, iconVersion: 1 });
		// The failed map was left untouched.
		expect(await getMapImage(db, 'de_nuke')).toBeNull();
	});

	it("'missing' skips maps that have images; 'all' refreshes imports but never uploads", async () => {
		const f = fakeFetch([]);
		await importMapImages(db, { mode: 'missing', fetch: f });
		expect((await importMapImages(db, { mode: 'missing', fetch: f })).skipped).toContain(
			'de_mirage'
		);

		await importMapImages(db, { mode: 'all', fetch: f });
		expect((await listMaps(db)).find((m) => m.name === 'de_mirage')?.imageVersion).toBe(2);

		const id = await idOf('de_mirage');
		ok(await setMapImage(db, id, PNG));
		const uploaded = await getMapImage(db, 'de_mirage');
		await importMapImages(db, { mode: 'all', fetch: f });
		const after = await getMapImage(db, 'de_mirage');
		expect(after?.version).toBe(uploaded?.version);
		expect(Buffer.from(after!.bytes).equals(Buffer.from(uploaded!.bytes))).toBe(true);
		// Removing the upload lets the next import fill it again.
		ok(await setMapImage(db, id, null));
		await importMapImages(db, { mode: 'missing', fetch: f });
		expect((await listMaps(db)).find((m) => m.name === 'de_mirage')?.imageSource).toBe(
			'cs2-map-icons'
		);
	});

	it('a bad index throws (so the caller can report it) and changes nothing', async () => {
		const f = (async () => Response.json({ broken: true })) as unknown as typeof fetch;
		await expect(importMapImages(db, { mode: 'missing', fetch: f })).rejects.toThrow();
		expect(await getMapImage(db, 'de_mirage')).toBeNull();
	});
});

describe('lobby maps (fixed)', () => {
	it('BO3: three distinct maps in order, knife for sides, then ready', async () => {
		const id = await lockedLobby();
		ok(await updateFormat(db, id, ADMIN, { series: 'bo3', mapMode: 'fixed', wingman: false }));
		ok(await continueToMaps(db, id, ADMIN));
		expect((await snap(id)).state).toBe('maps');

		const [nuke, ancient, mirage] = await Promise.all(
			['de_nuke', 'de_ancient', 'de_mirage'].map(idOf)
		);
		expect(await chooseFixedMaps(db, id, P[1], [nuke, ancient, mirage])).toEqual({
			ok: false,
			error: 'not_lobby_admin'
		});
		expect(await chooseFixedMaps(db, id, ADMIN, [nuke, ancient])).toEqual({
			ok: false,
			error: 'wrong_map_count'
		});
		expect(await chooseFixedMaps(db, id, ADMIN, [nuke, nuke, ancient])).toEqual({
			ok: false,
			error: 'duplicate_map'
		});
		const overpass = await idOf('de_overpass'); // Wingman-only, not in the 5v5 pool
		expect(await chooseFixedMaps(db, id, ADMIN, [nuke, ancient, overpass])).toEqual({
			ok: false,
			error: 'map_not_in_pool'
		});

		ok(await chooseFixedMaps(db, id, ADMIN, [nuke, ancient, mirage]));
		const s = await snap(id);
		expect(s.state).toBe('ready');
		expect(s.maps.map((m) => [m.name, m.side])).toEqual([
			['de_nuke', 'knife'],
			['de_ancient', 'knife'],
			['de_mirage', 'knife']
		]);
	});

	it('only offers active maps: a deactivated map is refused', async () => {
		const id = await lockedLobby();
		ok(await continueToMaps(db, id, ADMIN));
		const dust = await idOf('de_dust2');
		await db.update(maps).set({ active: false }).where(eq(maps.id, dust));
		expect(await chooseFixedMaps(db, id, ADMIN, [dust])).toEqual({
			ok: false,
			error: 'map_not_in_pool'
		});
	});

	it('Wingman lobbies use the Wingman pool; Wingman needs 2v2', async () => {
		const id = await lockedLobby();
		ok(await updateFormat(db, id, ADMIN, { series: 'bo1', mapMode: 'fixed', wingman: true }));
		ok(await continueToMaps(db, id, ADMIN));
		expect(await chooseFixedMaps(db, id, ADMIN, [await idOf('de_mirage')])).toEqual({
			ok: false,
			error: 'map_not_in_pool'
		});
		ok(await chooseFixedMaps(db, id, ADMIN, [await idOf('de_overpass')]));

		const { lobbyId: big } = ok(await createLobby(db, P[5]));
		expect(
			await updateFormat(db, big, P[5], { series: 'bo1', mapMode: 'fixed', wingman: true })
		).toEqual({ ok: false, error: 'wingman_needs_2v2' });
	});

	it('leaving 2v2 turns Wingman off', async () => {
		const { lobbyId } = ok(await createLobby(db, ADMIN));
		const v = (await snap(lobbyId)).version;
		ok(await updateSettings(db, lobbyId, ADMIN, v, { teamSize: 2, spectatorSlots: 2 }));
		ok(await updateFormat(db, lobbyId, ADMIN, { series: 'bo1', mapMode: 'fixed', wingman: true }));
		const v2 = (await snap(lobbyId)).version;
		ok(await updateSettings(db, lobbyId, ADMIN, v2, { teamSize: 3, spectatorSlots: 2 }));
		expect((await snap(lobbyId)).wingman).toBe(false);
	});

	it('format locks once maps start; change maps and reset clear the choice', async () => {
		const id = await lockedLobby();
		ok(await continueToMaps(db, id, ADMIN));
		expect(
			await updateFormat(db, id, ADMIN, { series: 'bo3', mapMode: 'fixed', wingman: false })
		).toEqual({ ok: false, error: 'not_open' });
		ok(await chooseFixedMaps(db, id, ADMIN, [await idOf('de_nuke')]));
		ok(await changeMaps(db, id, ADMIN));
		let s = await snap(id);
		expect(s).toMatchObject({ state: 'maps', maps: [] });
		expect(s.teams).not.toBeNull();

		ok(await chooseFixedMaps(db, id, ADMIN, [await idOf('de_nuke')]));
		ok(await resetToSetup(db, id, ADMIN));
		s = await snap(id);
		expect(s).toMatchObject({ state: 'open', maps: [], teams: null });
	});

	it("can't continue to maps until the draft is complete", async () => {
		const { lobbyId } = ok(await createLobby(db, ADMIN));
		ok(
			await updateSettings(db, lobbyId, ADMIN, (await snap(lobbyId)).version, {
				teamSize: 2,
				spectatorSlots: 0,
				teamMode: 'draft'
			})
		);
		for (const p of P.slice(1, 4)) ok(await joinLobby(db, lobbyId, p));
		ok(await setCaptain(db, lobbyId, ADMIN, P[1], true));
		ok(await setCaptain(db, lobbyId, ADMIN, P[2], true));
		ok(await startDraft(db, lobbyId, ADMIN, () => 0));
		expect(await continueToMaps(db, lobbyId, ADMIN)).toEqual({
			ok: false,
			error: 'teams_incomplete'
		});
		ok(await draftPick(db, lobbyId, P[1], P[0]));
		ok(await continueToMaps(db, lobbyId, ADMIN));
	});
});
