// Veto service against a real Postgres: who may act, timers, team votes, replay from veto_steps.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { createDb } from '../db/client';
import { lobbies, maps, users } from '../db/schema';
import { VETO_STEP_SECONDS, type LobbySnapshot } from '../../lobby/types';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import { seedMapsIfEmpty, listMaps } from '../maps/service';
import {
	changeMaps,
	continueToMaps,
	createLobby,
	draftPick,
	getLobbyById,
	joinLobby,
	leaveLobby,
	lockTeams,
	resetToSetup,
	resolveDueVeto,
	setCaptain,
	shuffleTeams,
	startDraft,
	startVeto,
	sweepVetoTimers,
	updateFormat,
	updateSettings,
	vetoChoose
} from '../lobby/service';

const db = createDb(TEST_DATABASE_URL);
const P = Array.from({ length: 6 }, (_, i) => `765611980000005${String(i).padStart(2, '0')}`);
const ADMIN = P[0];
const T0 = new Date('2026-12-13T20:00:00Z');
const later = (s: number) => new Date(T0.getTime() + s * 1000);
const STEP = VETO_STEP_SECONDS;
const heads = () => 0; // coin flip → team 1 is Team A; random choices take the first option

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
const snap = async (id: string) => (await getLobbyById(db, id))!;
const idOf = async (name: string) => (await listMaps(db)).find((m) => m.name === name)!.id;
const ids = (names: string[]) => Promise.all(names.map(idOf));
const failsWith = (error: string) => ({ ok: false, error });

/** A 2v2 lobby in the maps state, veto mode. Draft: P0 captains team 1 (with P2), P1 team 2. */
async function vetoLobby(opts: {
	mode: 'random' | 'draft';
	series?: 'bo1' | 'bo3';
	wingman?: boolean;
	spectator?: boolean;
}) {
	const { lobbyId } = ok(await createLobby(db, ADMIN));
	ok(
		await updateSettings(db, lobbyId, ADMIN, (await snap(lobbyId)).version, {
			teamSize: 2,
			spectatorSlots: opts.spectator ? 1 : 0,
			teamMode: opts.mode
		})
	);
	for (const p of P.slice(1, opts.spectator ? 5 : 4)) ok(await joinLobby(db, lobbyId, p));
	if (opts.mode === 'random') {
		ok(await shuffleTeams(db, lobbyId, ADMIN));
		ok(await lockTeams(db, lobbyId, ADMIN));
	} else {
		ok(await setCaptain(db, lobbyId, ADMIN, P[0], true));
		ok(await setCaptain(db, lobbyId, ADMIN, P[1], true));
		ok(await startDraft(db, lobbyId, ADMIN, heads));
		// P0 captains team 1, P1 team 2; team 1 picks first: P2, then P3 goes to team 2.
		ok(await draftPick(db, lobbyId, P[0], P[2]));
	}
	ok(
		await updateFormat(db, lobbyId, ADMIN, {
			series: opts.series ?? 'bo1',
			mapMode: 'veto',
			wingman: opts.wingman ?? false
		})
	);
	ok(await continueToMaps(db, lobbyId, ADMIN));
	return lobbyId;
}

const teamOf = (s: LobbySnapshot, team: 1 | 2) =>
	s.members.filter((m) => m.role === 'player' && m.team === team).map((m) => m.steamId);
const step = (s: LobbySnapshot) => s.veto!.current!;

describe('starting the veto', () => {
	it('only the lobby admin, only in veto mode; coin flip and frozen pool', async () => {
		const id = await vetoLobby({ mode: 'draft', series: 'bo3' });
		expect(await startVeto(db, id, P[1])).toEqual(failsWith('not_lobby_admin'));
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		expect(await startVeto(db, id, ADMIN)).toEqual(failsWith('veto_already_started'));

		const s = await snap(id);
		expect(s.veto).toMatchObject({ teamA: 1, mode: 'captain', votes: [], steps: [] });
		expect(s.veto!.pool.map((m) => m.name)).toEqual([
			'de_ancient',
			'de_anubis',
			'de_dust2',
			'de_inferno',
			'de_mirage',
			'de_nuke',
			'de_vertigo'
		]);
		expect(s.veto!.sequence.map((x) => `${x.team}:${x.action}`)).toEqual([
			'1:ban',
			'2:ban',
			'1:pick',
			'2:side',
			'2:pick',
			'1:side',
			'1:ban',
			'2:ban'
		]);
		expect(step(s)).toMatchObject({ idx: 0, team: 1, action: 'ban', mapId: null });
		expect(step(s).msLeft).toBeLessThanOrEqual(STEP * 1000);

		// A pool change after the start doesn't affect the running veto.
		await db.update(maps).set({ active: false }).where(eq(maps.name, 'de_nuke'));
		expect((await snap(id)).veto!.pool).toHaveLength(7);
	});

	it('needs exactly 7 maps in the 5v5 pool', async () => {
		const id = await vetoLobby({ mode: 'draft' });
		await db.update(maps).set({ active: false }).where(eq(maps.name, 'de_nuke'));
		expect(await startVeto(db, id, ADMIN)).toEqual(failsWith('veto_pool_size'));
		await db.update(maps).set({ active: true }).where(eq(maps.name, 'de_nuke'));
		ok(await startVeto(db, id, ADMIN));
	});

	it('fixed-mode lobbies have no veto; Wingman veto is BO1 only', async () => {
		const id = await vetoLobby({ mode: 'random' });
		ok(await changeMapsBack(id));
		expect(await startVeto(db, id, ADMIN)).toEqual(failsWith('wrong_map_mode'));
		ok(await resetToSetup(db, id, ADMIN));
		expect(
			await updateFormat(db, id, ADMIN, { series: 'bo3', mapMode: 'veto', wingman: true })
		).toEqual(failsWith('veto_wingman_bo1'));
	});
});

/** Back from maps to setup and into fixed mode (helper for the mode test). */
async function changeMapsBack(id: string) {
	ok(await resetToSetup(db, id, ADMIN));
	ok(await updateFormat(db, id, ADMIN, { series: 'bo1', mapMode: 'fixed', wingman: false }));
	ok(await shuffleTeams(db, id, ADMIN));
	ok(await lockTeams(db, id, ADMIN));
	return continueToMaps(db, id, ADMIN);
}

describe('captain veto (draft lobbies)', () => {
	it('BO3 end to end: only the captain on the clock acts; 3 maps with sides; replayed from the log', async () => {
		const id = await vetoLobby({ mode: 'draft', series: 'bo3' });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		const [ancient, anubis, dust2, inferno, mirage, nuke, vertigo] = await ids([
			'de_ancient',
			'de_anubis',
			'de_dust2',
			'de_inferno',
			'de_mirage',
			'de_nuke',
			'de_vertigo'
		]);
		const act = (who: string, idx: number, choice: { mapId: number } | { side: 'ct' | 't' }) =>
			vetoChoose(db, id, who, idx, choice, { now: T0 });

		// Team 1 (captain P0) is Team A. Out-of-turn and non-captain attempts fail.
		expect(await act(P[1], 0, { mapId: ancient })).toEqual(failsWith('not_your_turn'));
		expect(await act(P[2], 0, { mapId: ancient })).toEqual(failsWith('not_veto_captain'));
		expect(await act(P[0], 0, { side: 'ct' })).toEqual(failsWith('bad_choice'));
		ok(await act(P[0], 0, { mapId: ancient }));
		// A repeated click for step 0 can't land on step 1.
		expect(await act(P[0], 0, { mapId: anubis })).toEqual(failsWith('veto_step_over'));
		expect(await act(P[1], 1, { mapId: ancient })).toEqual(failsWith('map_unavailable'));
		ok(await act(P[1], 1, { mapId: anubis }));
		ok(await act(P[0], 2, { mapId: mirage })); // map 1, picked by team 1
		expect(step(await snap(id))).toMatchObject({ idx: 3, team: 2, action: 'side', mapId: mirage });
		expect(await act(P[1], 3, { mapId: dust2 })).toEqual(failsWith('bad_choice'));
		ok(await act(P[1], 3, { side: 'ct' }));
		expect(await act(P[1], 4, { mapId: mirage })).toEqual(failsWith('map_unavailable'));
		ok(await act(P[1], 4, { mapId: nuke })); // map 2, picked by team 2
		ok(await act(P[0], 5, { side: 't' }));
		ok(await act(P[0], 6, { mapId: dust2 }));
		ok(await act(P[1], 7, { mapId: vertigo }));

		const s = await snap(id);
		expect(s.state).toBe('ready');
		expect(s.veto!.current).toBeNull();
		expect(s.maps.map((m) => [m.name, m.side, m.sideTeam, m.pickedBy])).toEqual([
			['de_mirage', 'ct', 2, 1],
			['de_nuke', 't', 1, 2],
			['de_inferno', 'knife', null, null]
		]);
		expect(s.veto!.steps.map((x) => [x.action, x.team, x.method])).toEqual([
			['ban', 1, 'captain'],
			['ban', 2, 'captain'],
			['pick', 1, 'captain'],
			['side', 2, 'captain'],
			['pick', 2, 'captain'],
			['side', 1, 'captain'],
			['ban', 1, 'captain'],
			['ban', 2, 'captain'],
			['decider', null, null]
		]);
		expect(inferno).toBe(s.maps[2].id);
		expect(await act(P[0], 8, { mapId: inferno })).toEqual(failsWith('veto_not_running'));

		// A fresh read rebuilds exactly the same state from veto_steps.
		expect(await getLobbyById(db, id)).toEqual(s);
	});

	it('two clicks for the same step at once: exactly one counts', async () => {
		const id = await vetoLobby({ mode: 'draft' });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		const [a, b] = await ids(['de_ancient', 'de_anubis']);
		const results = await Promise.all([
			vetoChoose(db, id, P[0], 0, { mapId: a }, { now: T0 }),
			vetoChoose(db, id, P[0], 0, { mapId: b }, { now: T0 })
		]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect(results.find((r) => !r.ok)).toEqual(failsWith('veto_step_over'));
		expect((await snap(id)).veto!.steps).toHaveLength(1);
	});

	it('a captain who runs out of time gets a random valid choice; then the next step starts', async () => {
		const id = await vetoLobby({ mode: 'draft' });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		expect(await resolveDueVeto(db, id, { now: later(STEP - 1) })).toEqual(
			failsWith('veto_not_running')
		);
		// Too late to act once the deadline has passed.
		const ancient = await idOf('de_ancient');
		expect(await vetoChoose(db, id, P[0], 0, { mapId: ancient }, { now: later(STEP) })).toEqual(
			failsWith('veto_step_over')
		);
		ok(await resolveDueVeto(db, id, { now: later(STEP), rng: heads }));
		const s = await snap(id);
		expect(s.veto!.steps[0]).toMatchObject({
			action: 'ban',
			team: 1,
			mapId: ancient,
			method: 'random',
			actorSteamId: null
		});
		expect(step(s).idx).toBe(1);
		// The next step got a fresh timer, counted from the timeout.
		const [row] = await db.select().from(lobbies).where(eq(lobbies.id, id));
		expect(row.vetoDeadline).toEqual(later(2 * STEP));
	});

	it('BO1 runs out entirely on timers: one map left, knife', async () => {
		const id = await vetoLobby({ mode: 'draft' });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		for (let i = 1; i <= 6; i++)
			ok(await resolveDueVeto(db, id, { now: later(i * STEP), rng: heads }));
		const s = await snap(id);
		expect(s.state).toBe('ready');
		expect(s.maps.map((m) => [m.name, m.side])).toEqual([['de_vertigo', 'knife']]);
		expect(s.veto!.steps.filter((x) => x.action === 'ban')).toHaveLength(6);
	});
});

describe('team vote (random lobbies)', () => {
	it('players of the acting team vote; the most votes win; others are refused', async () => {
		const id = await vetoLobby({ mode: 'random', spectator: true });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		let s = await snap(id);
		expect(s.veto!.mode).toBe('vote');
		const [a1, a2] = teamOf(s, 1);
		const [b1] = teamOf(s, 2);
		const spectator = s.members.find((m) => m.role === 'spectator')!.steamId;
		const [dust2, mirage, nuke] = await ids(['de_dust2', 'de_mirage', 'de_nuke']);
		const vote = (who: string, mapId: number) =>
			vetoChoose(db, id, who, 0, { mapId }, { now: later(1) });

		expect(await vote(b1, dust2)).toEqual(failsWith('not_your_turn'));
		expect(await vote(spectator, dust2)).toEqual(failsWith('not_your_turn'));
		expect(await vetoChoose(db, id, a1, 0, { side: 'ct' }, { now: later(1) })).toEqual(
			failsWith('bad_choice')
		);
		ok(await vote(a1, dust2));
		ok(await vote(a2, mirage));
		// Votes don't end the step, and can be changed until time is up.
		ok(await vote(a2, dust2));
		ok(await vote(a1, nuke));
		ok(await vote(a1, dust2));
		s = await snap(id);
		expect(step(s).idx).toBe(0);
		expect(s.veto!.votes).toEqual(
			expect.arrayContaining([
				{ steamId: a1, mapId: dust2, side: null },
				{ steamId: a2, mapId: dust2, side: null }
			])
		);
		expect(s.veto!.votes).toHaveLength(2);

		ok(await resolveDueVeto(db, id, { now: later(STEP), rng: heads }));
		s = await snap(id);
		expect(s.veto!.steps[0]).toMatchObject({ mapId: dust2, method: 'vote', team: 1 });
		// The next step has no votes yet; Team A bans again in BO1.
		expect(step(s)).toMatchObject({ idx: 1, team: 1 });
		expect(s.veto!.votes).toEqual([]);
		expect(await vetoChoose(db, id, a1, 1, { mapId: dust2 }, { now: later(STEP + 1) })).toEqual(
			failsWith('map_unavailable')
		);
	});

	it('a tie is broken at random among the leaders; no votes → random', async () => {
		const id = await vetoLobby({ mode: 'random' });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		const [a1, a2] = teamOf(await snap(id), 1);
		const [nuke, anubis] = await ids(['de_nuke', 'de_anubis']);
		ok(await vetoChoose(db, id, a1, 0, { mapId: nuke }, { now: later(1) }));
		ok(await vetoChoose(db, id, a2, 0, { mapId: anubis }, { now: later(1) }));
		// Leaders in pool order: anubis, nuke. A "last" rng takes nuke.
		ok(await resolveDueVeto(db, id, { now: later(STEP), rng: (n) => n - 1 }));
		ok(await resolveDueVeto(db, id, { now: later(2 * STEP), rng: heads }));
		const s = await snap(id);
		expect(s.veto!.steps.map((x) => [x.mapId, x.method])).toEqual([
			[nuke, 'vote'],
			[await idOf('de_ancient'), 'random']
		]);
	});

	it('Wingman: teams alternate bans over the Wingman pool until one map is left', async () => {
		// A 4-map Wingman pool keeps the sequence short.
		await db
			.update(maps)
			.set({ wingman: false })
			.where(inArray(maps.name, ['de_cbble', 'de_debris', 'de_eldorado', 'de_poseidon']));
		const id = await vetoLobby({ mode: 'random', wingman: true });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		let s = await snap(id);
		expect(s.veto!.pool.map((m) => m.name)).toEqual([
			'de_inferno',
			'de_nuke',
			'de_vertigo',
			'de_overpass'
		]);
		expect(s.veto!.sequence.map((x) => `${x.team}:${x.action}`)).toEqual([
			'1:ban',
			'2:ban',
			'1:ban'
		]);
		const [inferno, vertigo, overpass] = await ids(['de_inferno', 'de_vertigo', 'de_overpass']);
		const t1 = teamOf(s, 1);
		const t2 = teamOf(s, 2);
		ok(await vetoChoose(db, id, t1[0], 0, { mapId: overpass }, { now: later(1) }));
		ok(await resolveDueVeto(db, id, { now: later(STEP) }));
		ok(await vetoChoose(db, id, t2[1], 1, { mapId: inferno }, { now: later(STEP + 1) }));
		ok(await resolveDueVeto(db, id, { now: later(2 * STEP) }));
		ok(await vetoChoose(db, id, t1[1], 2, { mapId: vertigo }, { now: later(2 * STEP + 1) }));
		ok(await resolveDueVeto(db, id, { now: later(3 * STEP) }));
		s = await snap(id);
		expect(s.state).toBe('ready');
		expect(s.maps.map((m) => [m.name, m.side])).toEqual([['de_nuke', 'knife']]);
	});
});

describe('timers, resets and changes', () => {
	it('the sweep resolves only steps that are due', async () => {
		const a = await vetoLobby({ mode: 'draft' });
		ok(await startVeto(db, a, ADMIN, { now: T0, rng: heads }));
		expect(await sweepVetoTimers(db, later(STEP - 1))).toBe(0);
		expect(await sweepVetoTimers(db, later(STEP))).toBe(1);
		expect((await snap(a)).veto!.steps).toHaveLength(1);
		expect(await sweepVetoTimers(db, later(STEP))).toBe(0);
	});

	it('reset mid-veto clears it; change maps after the veto lets it run again', async () => {
		const id = await vetoLobby({ mode: 'draft' });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		ok(await vetoChoose(db, id, P[0], 0, { mapId: await idOf('de_ancient') }, { now: T0 }));
		ok(await resetToSetup(db, id, ADMIN));
		let s = await snap(id);
		expect([s.state, s.veto, s.maps]).toEqual(['open', null, []]);
		const [row] = await db.select().from(lobbies).where(eq(lobbies.id, id));
		expect([row.vetoDeadline, row.vetoPool, row.vetoTeamA]).toEqual([null, null, null]);
		expect(await sweepVetoTimers(db, later(100))).toBe(0);

		// Redo the draft, run a BO1 veto out on timers, then change maps.
		ok(await startDraft(db, id, ADMIN, heads));
		ok(await draftPick(db, id, P[0], P[2]));
		ok(await continueToMaps(db, id, ADMIN));
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		for (let i = 1; i <= 6; i++) ok(await resolveDueVeto(db, id, { now: later(i * STEP) }));
		expect((await snap(id)).state).toBe('ready');
		ok(await changeMaps(db, id, ADMIN));
		s = await snap(id);
		expect([s.state, s.veto, s.maps]).toEqual(['maps', null, []]);
		ok(await startVeto(db, id, ADMIN));
	});

	it('a player leaving mid-veto sends the lobby back to setup and stops the timer', async () => {
		const id = await vetoLobby({ mode: 'random' });
		ok(await startVeto(db, id, ADMIN, { now: T0, rng: heads }));
		ok(await leaveLobby(db, id, P[3]));
		const s = await snap(id);
		expect([s.state, s.veto]).toEqual(['open', null]);
		expect(await sweepVetoTimers(db, later(STEP))).toBe(0);
	});
});
