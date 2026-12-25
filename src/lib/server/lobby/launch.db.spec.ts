// Launch against a fake G5API: payloads, the audit log, failures at every step, safe retries.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/client';
import { g5apiCalls, gameServers, lobbies, lobbyTeams, users } from '../db/schema';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import { listMaps, seedMapsIfEmpty } from '../maps/service';
import { createG5Api, type G5Call } from '../g5api/client';
import {
	changeMaps,
	chooseFixedMaps,
	continueToMaps,
	createLobby,
	draftPick,
	getLobbyById,
	joinLobby,
	setCaptain,
	startDraft,
	updateFormat,
	updateSettings
} from './service';
import { launchLobby, launchServers, type ApiFactory } from './launch';
import { adminServers, setServerEnabled } from '#lib/server/servers/service.js';

const db = createDb(TEST_DATABASE_URL);
const P = Array.from({ length: 6 }, (_, i) => `765611980000007${String(i).padStart(2, '0')}`);
const ADMIN = P[0];
const SERVER = 7;
const BASE = 'http://g5.test/api';

beforeEach(async () => {
	await truncateAll(db.$client);
	await db.insert(users).values(P.map((steamId, i) => ({ steamId, personaName: `P${i}` })));
	await seedMapsIfEmpty(db);
	await setServerEnabled(db, { id: SERVER, name: 'Homelab #1' }, true);
});
afterAll(() => db.$client.end());

function ok<R extends { ok: boolean }>(r: R): Extract<R, { ok: true }> {
	if (!r.ok) throw new Error(JSON.stringify(r));
	return r as Extract<R, { ok: true }>;
}

type Seen = { method: string; path: string; body: unknown; auth: string | null };
/** Fail the `nth` (1-based, default 1st) request to `at`, once. */
type Fault = { at: string; status: number | 'network'; nth?: number; done?: boolean };

/** A fake G5API: records requests; `faults` make a given request fail. */
function fakeG5(faults: Fault[] = [], hooks: { beforeMatch?: () => Promise<void> } = {}) {
	const seen: Seen[] = [];
	let nextTeam = 100;
	const fetchFn = (async (input: Request) => {
		const req = input;
		const path = new URL(req.url).pathname.replace(/^\/api/, '');
		const key = `${req.method} ${path}`;
		const text = await req.text();
		seen.push({
			method: req.method,
			path,
			body: text ? JSON.parse(text) : null,
			auth: req.headers.get('cookie')
		});
		const nth = seen.filter((x) => `${x.method} ${x.path}` === key).length;
		const fault = faults.find((f) => f.at === key && !f.done && (f.nth ?? 1) === nth);
		if (fault) {
			fault.done = true;
			if (fault.status === 'network') throw new TypeError('fetch failed');
			if (fault.status === 302) {
				return new Response('Found. Redirecting to /auth/steam', {
					status: 302,
					headers: { location: '/auth/steam' }
				});
			}
			const message =
				fault.status === 403 ? 'This account is not allowed on this instance.' : 'Something broke.';
			return Response.json({ message }, { status: fault.status });
		}
		const servers = [
			{
				id: SERVER,
				display_name: 'Homelab #1',
				ip_string: '10.0.0.5',
				port: 27015,
				in_use: 0,
				public_server: 1
			},
			{
				id: 8,
				display_name: 'Other',
				ip_string: '10.0.0.6',
				port: 27015,
				in_use: 1,
				public_server: 0
			}
		];
		switch (key) {
			case 'GET /servers':
				return Response.json({ servers });
			case 'GET /servers/myservers':
				return Response.json({ servers: [] });
			case 'GET /servers/available':
				return Response.json({ servers: servers.filter((s) => !s.in_use) });
			case 'POST /teams':
				return Response.json({ message: 'Team successfully inserted.', id: nextTeam++ });
			case 'PUT /teams':
				return Response.json({ message: 'Team successfully updated.' });
			case 'POST /matches':
				await hooks.beforeMatch?.();
				return Response.json({ message: 'Match inserted successfully!', id: 42 });
		}
		return Response.json({ message: 'not found' }, { status: 404 });
	}) as unknown as typeof fetch;
	const factory: ApiFactory = (onCall: (c: G5Call) => Promise<void>) =>
		createG5Api({ baseUrl: BASE, session: 's:sekrit.sig/+=' }, { fetch: fetchFn, onCall });
	const count = (key: string) => seen.filter((s) => `${s.method} ${s.path}` === key).length;
	return { seen, factory, count };
}

/** A 2v2 draft lobby, BO3 fixed maps (Nuke, Ancient, Mirage), in ready. P0 captains team 1 with P2. */
async function readyLobby({ spectator = true } = {}) {
	const { lobbyId } = ok(await createLobby(db, ADMIN));
	ok(
		await updateSettings(db, lobbyId, ADMIN, (await getLobbyById(db, lobbyId))!.version, {
			teamSize: 2,
			spectatorSlots: 1,
			teamMode: 'draft'
		})
	);
	for (const p of P.slice(1, spectator ? 5 : 4)) ok(await joinLobby(db, lobbyId, p));
	ok(await setCaptain(db, lobbyId, ADMIN, P[0], true));
	ok(await setCaptain(db, lobbyId, ADMIN, P[1], true));
	ok(await startDraft(db, lobbyId, ADMIN, () => 0));
	ok(await draftPick(db, lobbyId, P[0], P[2]));
	ok(await updateFormat(db, lobbyId, ADMIN, { series: 'bo3', mapMode: 'fixed', wingman: false }));
	ok(await continueToMaps(db, lobbyId, ADMIN));
	const pool = await listMaps(db);
	const id = (n: string) => pool.find((m) => m.name === n)!.id;
	ok(await chooseFixedMaps(db, lobbyId, ADMIN, [id('de_nuke'), id('de_ancient'), id('de_mirage')]));
	return lobbyId;
}

const snap = async (id: string) => (await getLobbyById(db, id))!;
const calls = (lobbyId: string) =>
	db.select().from(g5apiCalls).where(eq(g5apiCalls.lobbyId, lobbyId)).orderBy(g5apiCalls.id);

describe('launch', () => {
	it('creates two teams and one match; the payloads match the lobby; every call is logged', async () => {
		const id = await readyLobby();
		const g5 = fakeG5();
		expect(await launchLobby(db, g5.factory, id, ADMIN, SERVER)).toEqual({ ok: true, matchId: 42 });

		expect(g5.seen.map((s) => `${s.method} ${s.path}`)).toEqual([
			'GET /servers/available',
			'POST /teams',
			'POST /teams',
			'POST /matches'
		]);
		// The member's own G5API session cookie, URL-encoded the way express-session sets it.
		expect(g5.seen.every((s) => s.auth === 'G5API=s%3Asekrit.sig%2F%2B%3D')).toBe(true);
		const { code } = await snap(id);
		// The join code is random: normalise it so the snapshot is stable.
		expect(
			JSON.parse(JSON.stringify(g5.seen.map((s) => s.body)).replaceAll(code, 'CODE'))
		).toMatchSnapshot();

		const s = await snap(id);
		expect(s.state).toBe('launched');
		expect(s.launch).toEqual({
			launching: false,
			error: null,
			matchId: 42,
			serverName: 'Homelab #1',
			serverAddress: '10.0.0.5:27015'
		});
		const teams = await db.select().from(lobbyTeams).where(eq(lobbyTeams.lobbyId, id));
		expect(teams.map((t) => [t.team, t.g5TeamId]).sort()).toEqual([
			[1, 100],
			[2, 101]
		]);
		const log = await calls(id);
		expect(log.map((c) => [c.method, c.path, c.status, c.error])).toEqual([
			['GET', '/servers/available', 200, null],
			['POST', '/teams', 200, null],
			['POST', '/teams', 200, null],
			['POST', '/matches', 200, null]
		]);
		expect(JSON.stringify(log)).not.toContain('sekrit');
		// The launched lobby frees its members.
		expect((await launchLobby(db, g5.factory, id, ADMIN, SERVER)).ok).toBe(false);
	});

	const steps: [string, Fault][] = [
		['listing servers', { at: 'GET /servers/available', status: 500 }],
		['creating team 1', { at: 'POST /teams', status: 500 }],
		['creating team 2', { at: 'POST /teams', status: 'network', nth: 2 }],
		['creating the match', { at: 'POST /matches', status: 500 }],
		['auth (302 to login)', { at: 'POST /matches', status: 302 }],
		['the allow-list (403)', { at: 'POST /matches', status: 403 }]
	];
	for (const [name, fault] of steps) {
		it(`a failure ${name} keeps the lobby ready with the error; a retry creates no duplicates`, async () => {
			const id = await readyLobby();
			const g5 = fakeG5([fault]);

			const first = await launchLobby(db, g5.factory, id, ADMIN, SERVER);
			expect(first.ok).toBe(false);
			let s = await snap(id);
			expect(s.state).toBe('ready');
			expect(s.launch.launching).toBe(false);
			expect(s.launch.error).toBeTruthy();
			if (!first.ok) expect(s.launch.error).toBe(first.message);
			if (fault.status === 302) {
				expect(s.launch.error).toBe('Your sign-in has expired. Sign in again, then retry.');
			}
			if (fault.status === 403) {
				expect(s.launch.error).toContain('This account is not allowed on this instance.');
			}
			expect((await calls(id)).some((c) => c.error)).toBe(true);

			ok(await launchLobby(db, g5.factory, id, ADMIN, SERVER));
			s = await snap(id);
			expect(s.state).toBe('launched');
			expect(s.launch.error).toBeNull();
			// Exactly two teams and one match were ever created in G5API.
			const created = g5.seen.filter((x) => x.method === 'POST' && x.path === '/teams').length;
			expect(created - (fault.at === 'POST /teams' ? 1 : 0)).toBe(2);
			expect(g5.count('POST /matches') - (fault.at === 'POST /matches' ? 1 : 0)).toBe(1);
			// Teams stored before the match failed are updated in place by the retry.
			if (fault.at === 'POST /matches') expect(g5.count('PUT /teams')).toBe(2);
		});
	}

	it('a retry reuses teams created by the failed attempt (and refreshes them)', async () => {
		const id = await readyLobby();
		const g5 = fakeG5([{ at: 'POST /matches', status: 500 }]);
		expect((await launchLobby(db, g5.factory, id, ADMIN, SERVER)).ok).toBe(false);
		ok(await launchLobby(db, g5.factory, id, ADMIN, SERVER));
		expect(g5.seen.map((s) => `${s.method} ${s.path}`)).toEqual([
			'GET /servers/available',
			'POST /teams',
			'POST /teams',
			'POST /matches',
			'GET /servers/available',
			'PUT /teams',
			'PUT /teams',
			'POST /matches'
		]);
		expect((g5.seen[5].body as [{ id: number }])[0].id).toBe(100);
		const match = g5.seen.at(-1)!.body as [{ team1_id: number; team2_id: number }];
		expect([match[0].team1_id, match[0].team2_id]).toEqual([100, 101]);
	});

	it('a match already created is never created again: the retry just finishes', async () => {
		const id = await readyLobby();
		await db.update(lobbies).set({ g5MatchId: 42, serverId: SERVER }).where(eq(lobbies.id, id));
		const g5 = fakeG5();
		expect(await launchLobby(db, g5.factory, id, ADMIN, 99)).toEqual({ ok: true, matchId: 42 });
		expect(g5.seen).toEqual([]);
		expect((await snap(id)).state).toBe('launched');
	});

	it('refuses non-admins, lobbies not ready, disabled or busy servers', async () => {
		const id = await readyLobby();
		const g5 = fakeG5();
		expect(await launchLobby(db, g5.factory, id, P[1], SERVER)).toMatchObject({
			error: 'not_lobby_admin'
		});
		// Server 8 is known to G5API but not enabled here; enabled but in use → unavailable.
		expect(await launchLobby(db, g5.factory, id, ADMIN, 8)).toMatchObject({
			error: 'server_not_enabled'
		});
		await setServerEnabled(db, { id: 8, name: 'Other' }, true);
		expect(await launchLobby(db, g5.factory, id, ADMIN, 8)).toMatchObject({
			error: 'server_unavailable'
		});
		expect((await snap(id)).launch.error).toBe(
			'That server is in use or no longer available in G5API. Pick another one.'
		);
		ok(await changeMaps(db, id, ADMIN));
		expect(await launchLobby(db, g5.factory, id, ADMIN, SERVER)).toMatchObject({
			error: 'bad_transition'
		});
		expect(g5.count('POST /teams')).toBe(0);
	});

	it('two launches at once: one runs, the other is told a launch is in progress', async () => {
		const id = await readyLobby();
		const g5 = fakeG5();
		const results = await Promise.all([
			launchLobby(db, g5.factory, id, ADMIN, SERVER),
			launchLobby(db, g5.factory, id, ADMIN, SERVER)
		]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect(results.find((r) => !r.ok)).toMatchObject({ error: 'launching' });
		expect(g5.count('POST /matches')).toBe(1);
	});

	it('a crashed launch claim expires', async () => {
		const id = await readyLobby();
		const g5 = fakeG5();
		await db.update(lobbies).set({ launchStartedAt: new Date() }).where(eq(lobbies.id, id));
		expect(await launchLobby(db, g5.factory, id, ADMIN, SERVER)).toMatchObject({
			error: 'launching'
		});
		await db
			.update(lobbies)
			.set({ launchStartedAt: new Date(Date.now() - 3 * 60_000) })
			.where(eq(lobbies.id, id));
		ok(await launchLobby(db, g5.factory, id, ADMIN, SERVER));
	});

	it('changing maps mid-launch cancels it: no stale match id is kept', async () => {
		const id = await readyLobby();
		const g5 = fakeG5([], {
			beforeMatch: async () => {
				ok(await changeMaps(db, id, ADMIN));
			}
		});
		expect(await launchLobby(db, g5.factory, id, ADMIN, SERVER)).toMatchObject({
			error: 'launch_failed'
		});
		const [row] = await db.select().from(lobbies).where(eq(lobbies.id, id));
		expect([row.state, row.g5MatchId, row.launchStartedAt]).toEqual(['maps', null, null]);
	});
});

describe('servers', () => {
	it('launch screen: available in G5API and enabled here', async () => {
		const g5 = fakeG5();
		const api = g5.factory(async () => {});
		expect(await launchServers(db, api)).toEqual([
			{ id: SERVER, name: 'Homelab #1', address: '10.0.0.5:27015' }
		]);
		await setServerEnabled(db, { id: SERVER, name: 'Homelab #1' }, false);
		expect(await launchServers(db, api)).toEqual([]);
	});

	it('admin list: every server, with enabled flags; servers gone from G5API are flagged', async () => {
		await setServerEnabled(db, { id: 3, name: 'Old box' }, true);
		const api = fakeG5().factory(async () => {});
		const me = {
			g5Id: 1,
			steamId: ADMIN,
			personaName: 'P0',
			avatarUrl: null,
			isAdmin: false
		};
		const list = await adminServers(db, api, me);
		expect(list.map((s) => [s.id, s.enabled, s.inUse, s.missing])).toEqual([
			[SERVER, true, false, false],
			[8, false, true, false],
			[3, true, false, true]
		]);
		// Listing records the addresses it sees (for duplicate checks) without offering anything new.
		const rows = await db.select().from(gameServers);
		expect(
			rows
				.filter((r) => r.enabled)
				.map((r) => r.g5ServerId)
				.sort()
		).toEqual([3, SERVER].sort());
		expect(rows.find((r) => r.g5ServerId === 8)).toMatchObject({ enabled: false });
	});
});
