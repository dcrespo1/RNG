// Test players (TEST_PLAYERS=on): filling a lobby, and the lobby admin acting for them.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import { seedMapsIfEmpty } from '../maps/service';
import { isTestPlayer, testPlayerId, TEST_PLAYER_MAX } from '../../lobby/test-players';
import {
	addTestPlayers,
	continueToMaps,
	createLobby,
	draftPick,
	getLobbyById,
	joinLobby,
	lockTeams,
	removeTestPlayers,
	setCaptain,
	shuffleTeams,
	startDraft,
	startVeto,
	updateFormat,
	updateSettings,
	vetoChoose
} from './service';

const db = createDb(TEST_DATABASE_URL);
const P = Array.from({ length: 3 }, (_, i) => `765611980000007${String(i).padStart(2, '0')}`);
const ADMIN = P[0];
const T0 = new Date('2026-12-15T20:00:00Z');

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
const bots = async (id: string) =>
	(await snap(id)).members.filter((m) => isTestPlayer(m.steamId)).map((m) => m.steamId);

describe('test player ids', () => {
	it('are SteamID64-shaped but below every real account', () => {
		expect(testPlayerId(1)).toMatch(/^7656119\d{10}$/);
		expect(BigInt(testPlayerId(TEST_PLAYER_MAX))).toBeLessThan(76561197960265728n);
		expect(isTestPlayer(testPlayerId(1))).toBe(true);
		expect(isTestPlayer(testPlayerId(TEST_PLAYER_MAX + 1))).toBe(false);
		expect(isTestPlayer(P[0])).toBe(false);
		expect(isTestPlayer('nope')).toBe(false);
	});
});

describe('addTestPlayers / removeTestPlayers', () => {
	it('fills the free player slots, only for the lobby admin', async () => {
		const { lobbyId } = ok(await createLobby(db, ADMIN));
		ok(await joinLobby(db, lobbyId, P[1]));
		expect(await addTestPlayers(db, lobbyId, P[1])).toEqual({
			ok: false,
			error: 'not_lobby_admin'
		});
		expect(ok(await addTestPlayers(db, lobbyId, ADMIN)).added).toBe(8);
		const s = await snap(lobbyId);
		expect(s.members.filter((m) => m.role === 'player')).toHaveLength(10);
		expect(s.members.find((m) => m.steamId === testPlayerId(1))?.personaName).toBe('Test player 1');
		expect(await addTestPlayers(db, lobbyId, ADMIN)).toEqual({ ok: false, error: 'full' });
	});

	it('never puts one test player in two active lobbies', async () => {
		const a = ok(await createLobby(db, ADMIN)).lobbyId;
		const b = ok(await createLobby(db, P[1])).lobbyId;
		await Promise.all([addTestPlayers(db, a, ADMIN), addTestPlayers(db, b, P[1])]);
		const inA = await bots(a);
		const inB = await bots(b);
		expect(inA).toHaveLength(9);
		expect(inB).toHaveLength(9);
		expect(inA.filter((id) => inB.includes(id))).toEqual([]);
	});

	it('removing them breaks formed teams back to setup', async () => {
		const { lobbyId } = ok(await createLobby(db, ADMIN));
		ok(await addTestPlayers(db, lobbyId, ADMIN));
		ok(await shuffleTeams(db, lobbyId, ADMIN));
		ok(await removeTestPlayers(db, lobbyId, ADMIN));
		const s = await snap(lobbyId);
		expect(s.members.map((m) => m.steamId)).toEqual([ADMIN]);
		expect(s.teams).toBeNull();
	});
});

/** A 2v2 draft: ADMIN captains team 1, test player 1 captains team 2. */
async function draftWithBots() {
	const { lobbyId } = ok(await createLobby(db, ADMIN));
	ok(
		await updateSettings(db, lobbyId, ADMIN, (await snap(lobbyId)).version, {
			teamSize: 2,
			spectatorSlots: 0,
			teamMode: 'draft'
		})
	);
	ok(await joinLobby(db, lobbyId, P[1]));
	ok(await addTestPlayers(db, lobbyId, ADMIN));
	const [bot1, bot2] = await bots(lobbyId);
	ok(await setCaptain(db, lobbyId, ADMIN, ADMIN, true));
	ok(await setCaptain(db, lobbyId, ADMIN, bot1, true));
	ok(await startDraft(db, lobbyId, ADMIN, () => 1)); // team 2 (the test player) picks first
	return { lobbyId, bot1, bot2 };
}

describe('the lobby admin acts for test players', () => {
	it('picks for a test-player captain on the clock; nobody else can', async () => {
		const { lobbyId, bot2 } = await draftWithBots();
		expect((await snap(lobbyId)).draft?.onTheClock).toBe(2);
		expect(await draftPick(db, lobbyId, P[1], bot2)).toMatchObject({ ok: false });
		ok(await draftPick(db, lobbyId, ADMIN, bot2));
		const s = await snap(lobbyId);
		expect(s.members.find((m) => m.steamId === bot2)?.team).toBe(2);
		expect(s.draft?.onTheClock).toBeNull(); // P1 went to team 1 automatically
	});

	it('chooses in the veto for a test-player captain', async () => {
		const { lobbyId, bot1, bot2 } = await draftWithBots();
		ok(await draftPick(db, lobbyId, ADMIN, bot2));
		ok(await updateFormat(db, lobbyId, ADMIN, { series: 'bo1', mapMode: 'veto', wingman: false }));
		ok(await continueToMaps(db, lobbyId, ADMIN));
		ok(await startVeto(db, lobbyId, ADMIN, { now: T0, rng: () => 1 })); // team 2 is Team A
		const v = (await snap(lobbyId)).veto!;
		expect(v.current?.team).toBe(2);
		const mapId = v.pool[0].id;
		// P1 (team 1, not captain) can't; the admin can, as the test captain.
		expect(await vetoChoose(db, lobbyId, P[1], 0, { mapId }, { now: T0 })).toMatchObject({
			ok: false
		});
		ok(await vetoChoose(db, lobbyId, ADMIN, 0, { mapId }, { now: T0 }));
		const step = (await snap(lobbyId)).veto!.steps[0];
		expect(step).toMatchObject({ action: 'ban', mapId, actorSteamId: bot1, method: 'captain' });
	});

	it('votes for every test player of the other team in a random lobby', async () => {
		const { lobbyId } = ok(await createLobby(db, ADMIN));
		ok(
			await updateSettings(db, lobbyId, ADMIN, (await snap(lobbyId)).version, {
				teamSize: 2,
				spectatorSlots: 0,
				teamMode: 'random'
			})
		);
		ok(await addTestPlayers(db, lobbyId, ADMIN));
		ok(await shuffleTeams(db, lobbyId, ADMIN));
		ok(await lockTeams(db, lobbyId, ADMIN));
		ok(await updateFormat(db, lobbyId, ADMIN, { series: 'bo1', mapMode: 'veto', wingman: false }));
		ok(await continueToMaps(db, lobbyId, ADMIN));
		const adminTeam = (await snap(lobbyId)).members.find((m) => m.steamId === ADMIN)!.team!;
		const otherTeam = adminTeam === 1 ? 2 : 1;
		// Team A is the admin's opponents.
		ok(await startVeto(db, lobbyId, ADMIN, { now: T0, rng: () => (otherTeam === 1 ? 0 : 1) }));
		const v = (await snap(lobbyId)).veto!;
		expect(v.current?.team).toBe(otherTeam);
		ok(await vetoChoose(db, lobbyId, ADMIN, 0, { mapId: v.pool[2].id }, { now: T0 }));
		const votes = (await snap(lobbyId)).veto!.votes;
		expect(votes).toHaveLength(2);
		expect(votes.every((x) => isTestPlayer(x.steamId) && x.mapId === v.pool[2].id)).toBe(true);
	});
});
