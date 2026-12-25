// Team assignment (random + draft) through the lobby service, on a real Postgres.
import { teamPayload } from './launch-payload';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import { partitionKey } from '../draft/random';
import type { LobbySnapshot } from '../../lobby/types';
import {
	cancelLobby,
	createLobby,
	draftPick,
	getLobbyById,
	joinLobby,
	kickMember,
	leaveLobby,
	lockTeams,
	renameTeam,
	resetToSetup,
	setCaptain,
	shuffleTeams,
	startDraft,
	switchRole,
	updateSettings,
	type LobbySettings
} from './service';

const db = createDb(TEST_DATABASE_URL);
const P = Array.from({ length: 12 }, (_, i) => `765611980000002${String(i).padStart(2, '0')}`);
const ADMIN = P[0];

beforeEach(async () => {
	await truncateAll(db.$client);
	await db.insert(users).values(P.map((steamId, i) => ({ steamId, personaName: `P${i}` })));
});
afterAll(() => db.$client.end());

const snap = async (id: string) => (await getLobbyById(db, id))!;
function ok<R extends { ok: boolean }>(r: R): Extract<R, { ok: true }> {
	if (!r.ok) throw new Error(JSON.stringify(r));
	return r as Extract<R, { ok: true }>;
}

/** A lobby of `size`v`size` with every player slot filled (P0 is admin) and one spectator. */
async function fullLobby(size: number, settings: Partial<LobbySettings> = {}) {
	const { lobbyId } = ok(await createLobby(db, ADMIN));
	ok(
		await updateSettings(db, lobbyId, ADMIN, (await snap(lobbyId)).version, {
			teamSize: size,
			spectatorSlots: 1,
			...settings
		})
	);
	for (const p of P.slice(1, size * 2)) ok(await joinLobby(db, lobbyId, p, 'player'));
	ok(await joinLobby(db, lobbyId, P[11], 'spectator'));
	return lobbyId;
}

const teamOf = (s: LobbySnapshot, t: 1 | 2) =>
	s.members.filter((m) => m.team === t).map((m) => m.steamId);
const split = (s: LobbySnapshot) => ({ 1: teamOf(s, 1), 2: teamOf(s, 2) });

describe('random teams', () => {
	it('shuffles into equal teams, re-rolls into a different split, then locks', async () => {
		const id = await fullLobby(5);
		ok(await shuffleTeams(db, id, ADMIN));
		let s = await snap(id);
		expect(teamOf(s, 1)).toHaveLength(5);
		expect(teamOf(s, 2)).toHaveLength(5);
		expect(s.members.find((m) => m.role === 'spectator')?.team).toBeNull();
		expect(s.teams).toEqual({ 1: 'Team A', 2: 'Team B' });
		expect(s.state).toBe('open');

		const before = partitionKey(split(s));
		ok(await shuffleTeams(db, id, ADMIN));
		s = await snap(id);
		expect(partitionKey(split(s))).not.toBe(before);

		ok(await lockTeams(db, id, ADMIN));
		expect((await snap(id)).state).toBe('teams');
		// Locked: no more re-rolls.
		expect(await shuffleTeams(db, id, ADMIN)).toEqual({ ok: false, error: 'not_open' });
	});

	it('needs every player slot filled, the lobby admin, and random mode', async () => {
		const { lobbyId } = ok(await createLobby(db, ADMIN));
		await joinLobby(db, lobbyId, P[1]);
		expect(await shuffleTeams(db, lobbyId, ADMIN)).toEqual({ ok: false, error: 'not_full' });
		ok(await cancelLobby(db, lobbyId, ADMIN));
		const id = await fullLobby(2);
		expect(await shuffleTeams(db, id, P[1])).toEqual({ ok: false, error: 'not_lobby_admin' });
		expect(await lockTeams(db, id, ADMIN)).toEqual({ ok: false, error: 'teams_not_formed' });
	});

	it('a player leaving after the shuffle clears the teams; a spectator leaving does not', async () => {
		const id = await fullLobby(2);
		ok(await shuffleTeams(db, id, ADMIN));
		ok(await leaveLobby(db, id, P[11])); // spectator
		expect((await snap(id)).teams).not.toBeNull();
		ok(await leaveLobby(db, id, P[1])); // player
		const s = await snap(id);
		expect(s.teams).toBeNull();
		expect(s.members.every((m) => m.team === null)).toBe(true);
	});

	it('kicking a player from locked teams sends the lobby back to setup', async () => {
		const id = await fullLobby(2);
		ok(await shuffleTeams(db, id, ADMIN));
		ok(await lockTeams(db, id, ADMIN));
		ok(await kickMember(db, id, ADMIN, P[2]));
		const s = await snap(id);
		expect(s.state).toBe('open');
		expect(s.teams).toBeNull();
	});
});

describe('captains draft', () => {
	async function draftLobby(size: number, order: 'alternate' | 'snake' = 'alternate') {
		const id = await fullLobby(size, { teamMode: 'draft', pickOrder: order });
		ok(await setCaptain(db, id, ADMIN, P[1], true));
		ok(await setCaptain(db, id, ADMIN, P[2], true));
		return id;
	}

	it('validates captain choice', async () => {
		const id = await fullLobby(2, { teamMode: 'draft' });
		expect(await setCaptain(db, id, ADMIN, P[11], true)).toEqual({
			ok: false,
			error: 'captain_not_player'
		});
		expect(await setCaptain(db, id, P[1], P[1], true)).toEqual({
			ok: false,
			error: 'not_lobby_admin'
		});
		ok(await setCaptain(db, id, ADMIN, P[1], true));
		expect(await startDraft(db, id, ADMIN)).toEqual({ ok: false, error: 'need_two_captains' });
		ok(await setCaptain(db, id, ADMIN, P[2], true));
		expect(await setCaptain(db, id, ADMIN, P[3], true)).toEqual({
			ok: false,
			error: 'too_many_captains'
		});
		ok(await setCaptain(db, id, ADMIN, P[2], false));
		ok(await setCaptain(db, id, ADMIN, P[3], true));
	});

	it('a captain switching to spectator stops being captain', async () => {
		const id = await fullLobby(2, { teamMode: 'draft' });
		ok(await setCaptain(db, id, ADMIN, P[1], true));
		await leaveLobby(db, id, P[11]); // free the spectator slot
		ok(await switchRole(db, id, P[1], 'spectator'));
		expect((await snap(id)).members.find((m) => m.steamId === P[1])?.isCaptain).toBe(false);
	});

	it('starts with a coin flip, names teams after captains, and enforces turn order', async () => {
		const id = await draftLobby(3);
		ok(await startDraft(db, id, ADMIN, () => 1)); // coin → team 2 picks first
		let s = await snap(id);
		expect(s.state).toBe('teams');
		expect(s.teams).toEqual({ 1: 'team_P1', 2: 'team_P2' });
		expect(s.draft).toEqual({ onTheClock: 2, firstPick: 2 });

		expect(await draftPick(db, id, P[1], P[3])).toEqual({ ok: false, error: 'not_your_turn' });
		expect(await draftPick(db, id, P[3], P[4])).toEqual({ ok: false, error: 'not_captain' });
		expect(await draftPick(db, id, P[2], P[11])).toEqual({ ok: false, error: 'not_in_pool' });
		expect(await draftPick(db, id, P[2], P[1])).toEqual({ ok: false, error: 'not_in_pool' });

		ok(await draftPick(db, id, P[2], P[3]));
		expect((await snap(id)).draft?.onTheClock).toBe(1);
		expect(await draftPick(db, id, P[1], P[3])).toEqual({ ok: false, error: 'already_picked' });
		ok(await draftPick(db, id, P[1], P[4]));
		ok(await draftPick(db, id, P[2], P[5])); // leaves one player: auto-assigned to team 1

		s = await snap(id);
		expect(s.draft?.onTheClock).toBeNull();
		expect(teamOf(s, 1).sort()).toEqual([P[1], P[4], P[0]].sort());
		expect(teamOf(s, 2).sort()).toEqual([P[2], P[3], P[5]].sort());
		expect(await draftPick(db, id, P[1], P[0])).toEqual({ ok: false, error: 'draft_complete' });
	});

	it('follows snake order', async () => {
		const id = await draftLobby(5, 'snake');
		ok(await startDraft(db, id, ADMIN, () => 0)); // team 1 first: 1 2 2 1 1 2 2 1
		let manual = 0;
		for (let s = await snap(id); s.draft?.onTheClock; s = await snap(id)) {
			const team = s.draft.onTheClock;
			const captain = s.members.find((m) => m.isCaptain && m.team === team)!.steamId;
			const target = s.members.find((m) => m.role === 'player' && m.team === null)!.steamId;
			ok(await draftPick(db, id, captain, target));
			manual++;
		}
		const s = await snap(id);
		const order = s.members
			.filter((m) => m.pickIndex !== null)
			.sort((a, b) => a.pickIndex! - b.pickIndex!)
			.map((m) => m.team);
		expect(order).toEqual([1, 2, 2, 1, 1, 2, 2, 1]);
		expect(manual).toBe(7); // the 8th was automatic
		expect(teamOf(s, 1)).toHaveLength(5);
		expect(teamOf(s, 2)).toHaveLength(5);
	});

	it('two simultaneous picks by the captain on the clock: only one lands', async () => {
		const id = await draftLobby(5);
		ok(await startDraft(db, id, ADMIN, () => 0));
		const results = await Promise.all([
			draftPick(db, id, P[1], P[3]),
			draftPick(db, id, P[1], P[4])
		]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: 'not_your_turn' });
	});

	it('can be reset to setup (captains kept) and the teams renamed', async () => {
		const id = await draftLobby(2);
		ok(await startDraft(db, id, ADMIN));
		expect(await renameTeam(db, id, P[1], 1, 'x')).toEqual({ ok: false, error: 'not_lobby_admin' });
		expect(await renameTeam(db, id, ADMIN, 1, '  ')).toEqual({ ok: false, error: 'bad_name' });
		expect(await renameTeam(db, id, ADMIN, 1, 'x'.repeat(33))).toEqual({
			ok: false,
			error: 'bad_name'
		});
		ok(await renameTeam(db, id, ADMIN, 1, '  Monkeys  '));
		expect((await snap(id)).teams?.[1]).toBe('Monkeys');

		expect(await resetToSetup(db, id, P[1])).toEqual({ ok: false, error: 'not_lobby_admin' });
		ok(await resetToSetup(db, id, ADMIN));
		const s = await snap(id);
		expect(s).toMatchObject({ state: 'open', teams: null, draft: null });
		expect(s.members.filter((m) => m.isCaptain).map((m) => m.steamId)).toEqual([P[1], P[2]]);
		expect(s.members.every((m) => m.team === null && m.pickIndex === null)).toBe(true);
		expect(await resetToSetup(db, id, ADMIN)).toEqual({ ok: false, error: 'already_in_setup' });
		ok(await startDraft(db, id, ADMIN));
		// The chosen name outlives the reset; the other team gets its default again.
		const again = await snap(id);
		expect(again.teams?.[1]).toBe('Monkeys');
		expect(again.teams?.[2]).toMatch(/^team_/);
		// And it is what G5API (and so the game server) gets.
		expect(teamPayload(again, 1).name).toBe('Monkeys');
	});

	it('random-mode actions are refused in draft mode and vice versa', async () => {
		const id = await fullLobby(2, { teamMode: 'draft' });
		expect(await shuffleTeams(db, id, ADMIN)).toEqual({ ok: false, error: 'wrong_mode' });
		const r = await fullLobbyFor(P.slice(5));
		expect(await setCaptain(db, r, P[5], P[6], true)).toEqual({ ok: false, error: 'wrong_mode' });
	});
});

/** A second, independent 2v2 random lobby with the given members (first is admin). */
async function fullLobbyFor(ps: string[]) {
	const { lobbyId } = ok(await createLobby(db, ps[0]));
	ok(
		await updateSettings(db, lobbyId, ps[0], (await snap(lobbyId)).version, {
			teamSize: 2,
			spectatorSlots: 0
		})
	);
	for (const p of ps.slice(1, 4)) ok(await joinLobby(db, lobbyId, p));
	return lobbyId;
}
