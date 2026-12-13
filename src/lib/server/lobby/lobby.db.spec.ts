// Lobby service against a real Postgres (pugmonkey_test).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import { createHub } from '../events/hub';
import type { LobbySnapshot } from '../../lobby/types';
import { CODE_RE } from './codes';
import {
	cancelLobby,
	createLobby,
	findActiveLobbyFor,
	getLobbyByCode,
	getLobbyById,
	joinLobby,
	kickMember,
	leaveLobby,
	LOBBY_CHANNEL,
	switchRole,
	updateSettings
} from './service';

const db = createDb(TEST_DATABASE_URL);
const P = Array.from({ length: 16 }, (_, i) => `765611980000001${String(i).padStart(2, '0')}`);
const [A, B, C, D, E] = P;

beforeEach(async () => {
	await truncateAll(db.$client);
	await db.insert(users).values(P.map((steamId, i) => ({ steamId, personaName: `P${i}` })));
});
afterAll(() => db.$client.end());

async function lobbyOf(admin: string, settings?: { teamSize: number; spectatorSlots: number }) {
	const res = await createLobby(db, admin);
	if (!res.ok) throw new Error(res.error);
	if (settings) {
		const lobby = (await getLobbyById(db, res.lobbyId))!;
		const s = await updateSettings(db, res.lobbyId, admin, lobby.version, settings);
		if (!s.ok) throw new Error(s.error);
	}
	return res;
}
const snap = async (id: string) => (await getLobbyById(db, id))!;

describe('create', () => {
	it('creates an open lobby with a code, the creator as admin and first player', async () => {
		const { lobbyId, code } = await lobbyOf(A);
		expect(code).toMatch(CODE_RE);
		const s = await snap(lobbyId);
		expect(s).toMatchObject({ state: 'open', adminSteamId: A, teamSize: 5, spectatorSlots: 2 });
		expect(s.members.map((m) => [m.steamId, m.role])).toEqual([[A, 'player']]);
		expect((await getLobbyByCode(db, code))?.id).toBe(lobbyId);
	});

	it('allows only one active lobby per user', async () => {
		const { code } = await lobbyOf(A);
		expect(await createLobby(db, A)).toEqual({ ok: false, error: 'in_other_lobby' });
		expect(await findActiveLobbyFor(db, A)).toMatchObject({ code });
	});
});

describe('join', () => {
	it('joins as player, is idempotent, and bumps the version', async () => {
		const { lobbyId } = await lobbyOf(A);
		const v = (await snap(lobbyId)).version;
		expect(await joinLobby(db, lobbyId, B)).toEqual({ ok: true, role: 'player' });
		expect(await joinLobby(db, lobbyId, B)).toMatchObject({ ok: true, alreadyMember: true });
		const s = await snap(lobbyId);
		expect(s.version).toBe(v + 1);
		expect(s.members.map((m) => m.steamId)).toEqual([A, B]);
	});

	it('overflows to spectators, then refuses when full', async () => {
		const { lobbyId } = await lobbyOf(A, { teamSize: 2, spectatorSlots: 1 });
		for (const p of [B, C, D])
			expect(await joinLobby(db, lobbyId, p)).toMatchObject({ role: 'player' });
		expect(await joinLobby(db, lobbyId, E)).toMatchObject({ role: 'spectator' });
		expect(await joinLobby(db, lobbyId, P[5])).toEqual({ ok: false, error: 'full' });
	});

	it('refuses cancelled lobbies and users already in another lobby', async () => {
		const one = await lobbyOf(A);
		const two = await lobbyOf(B);
		expect(await joinLobby(db, one.lobbyId, B)).toEqual({ ok: false, error: 'in_other_lobby' });
		await cancelLobby(db, one.lobbyId, A);
		expect(await joinLobby(db, one.lobbyId, C)).toEqual({ ok: false, error: 'cancelled' });
		expect(await joinLobby(db, two.lobbyId, A)).toMatchObject({ ok: true });
	});

	it('two simultaneous joins for the last slot: exactly one succeeds', async () => {
		const { lobbyId } = await lobbyOf(A, { teamSize: 2, spectatorSlots: 0 });
		await joinLobby(db, lobbyId, B);
		await joinLobby(db, lobbyId, C);
		const results = await Promise.all([joinLobby(db, lobbyId, D), joinLobby(db, lobbyId, E)]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, error: 'full' }]);
		expect((await snap(lobbyId)).members).toHaveLength(4);
	});

	it('a stampede never overfills the lobby', async () => {
		const { lobbyId } = await lobbyOf(A, { teamSize: 3, spectatorSlots: 2 });
		const results = await Promise.all(P.slice(1).map((p) => joinLobby(db, lobbyId, p)));
		expect(results.filter((r) => r.ok)).toHaveLength(7); // 6 players + 2 specs - creator
		const s = await snap(lobbyId);
		expect(s.members.filter((m) => m.role === 'player')).toHaveLength(6);
		expect(s.members.filter((m) => m.role === 'spectator')).toHaveLength(2);
	});

	it('one user racing to join two lobbies ends up in only one', async () => {
		const one = await lobbyOf(A);
		const two = await lobbyOf(B);
		const results = await Promise.all([
			joinLobby(db, one.lobbyId, C),
			joinLobby(db, two.lobbyId, C)
		]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
	});
});

describe('leave, kick, cancel', () => {
	it('passes admin to the longest-present member when the admin leaves', async () => {
		const { lobbyId } = await lobbyOf(A);
		await joinLobby(db, lobbyId, B);
		await joinLobby(db, lobbyId, C);
		expect(await leaveLobby(db, lobbyId, A)).toEqual({ ok: true });
		expect((await snap(lobbyId)).adminSteamId).toBe(B);
	});

	it('cancels the lobby when the last member leaves, freeing the code', async () => {
		const { lobbyId } = await lobbyOf(A);
		await leaveLobby(db, lobbyId, A);
		expect((await snap(lobbyId)).state).toBe('cancelled');
		expect(await findActiveLobbyFor(db, A)).toBeNull();
	});

	it('only the lobby admin kicks, never themselves', async () => {
		const { lobbyId } = await lobbyOf(A);
		await joinLobby(db, lobbyId, B);
		await joinLobby(db, lobbyId, C);
		expect(await kickMember(db, lobbyId, B, C)).toEqual({ ok: false, error: 'not_lobby_admin' });
		expect(await kickMember(db, lobbyId, A, A)).toEqual({ ok: false, error: 'cannot_kick_self' });
		expect(await kickMember(db, lobbyId, A, C)).toEqual({ ok: true });
		expect((await snap(lobbyId)).members.map((m) => m.steamId)).toEqual([A, B]);
		expect(await kickMember(db, lobbyId, A, C)).toEqual({ ok: false, error: 'not_member' });
	});

	it('only the lobby admin cancels', async () => {
		const { lobbyId } = await lobbyOf(A);
		await joinLobby(db, lobbyId, B);
		expect(await cancelLobby(db, lobbyId, B)).toEqual({ ok: false, error: 'not_lobby_admin' });
		expect(await cancelLobby(db, lobbyId, A)).toEqual({ ok: true });
		expect(await cancelLobby(db, lobbyId, A)).toEqual({ ok: false, error: 'not_open' });
	});
});

describe('settings and roles', () => {
	it('rejects stale versions and non-admins', async () => {
		const { lobbyId } = await lobbyOf(A);
		const v = (await snap(lobbyId)).version;
		await joinLobby(db, lobbyId, B); // version moves on
		const next = { teamSize: 4, spectatorSlots: 3 };
		expect(await updateSettings(db, lobbyId, A, v, next)).toEqual({ ok: false, error: 'stale' });
		const fresh = (await snap(lobbyId)).version;
		expect(await updateSettings(db, lobbyId, B, fresh, next)).toEqual({
			ok: false,
			error: 'not_lobby_admin'
		});
		expect(await updateSettings(db, lobbyId, A, fresh, next)).toEqual({ ok: true });
		expect(await snap(lobbyId)).toMatchObject(next);
	});

	it("won't shrink below the current headcount", async () => {
		const { lobbyId } = await lobbyOf(A);
		for (const p of [B, C, D, E]) await joinLobby(db, lobbyId, p);
		const v = (await snap(lobbyId)).version;
		expect(await updateSettings(db, lobbyId, A, v, { teamSize: 2, spectatorSlots: 2 })).toEqual({
			ok: false,
			error: 'too_many_players'
		});
	});

	it('switches between player and spectator when a slot is free', async () => {
		const { lobbyId } = await lobbyOf(A, { teamSize: 2, spectatorSlots: 1 });
		await joinLobby(db, lobbyId, B);
		expect(await switchRole(db, lobbyId, B, 'spectator')).toEqual({ ok: true });
		expect(await switchRole(db, lobbyId, A, 'spectator')).toEqual({
			ok: false,
			error: 'role_full'
		});
		expect(await switchRole(db, lobbyId, B, 'player')).toEqual({ ok: true });
	});
});

describe('events', () => {
	it('a committed change reaches hub subscribers via LISTEN/NOTIFY', async () => {
		const hub = createHub({
			url: TEST_DATABASE_URL,
			channel: LOBBY_CHANNEL,
			load: (id) => getLobbyById(db, id)
		});
		const { lobbyId } = await lobbyOf(A);
		const received: LobbySnapshot[] = [];
		const unsubscribe = await hub.subscribe(lobbyId, (s) => received.push(s));

		const t0 = Date.now();
		await joinLobby(db, lobbyId, B);
		await expect.poll(() => received.at(-1)?.members.length, { timeout: 1000 }).toBe(2);
		expect(Date.now() - t0).toBeLessThan(1000);

		// A failed action changes nothing and publishes nothing.
		const before = received.length;
		await joinLobby(db, lobbyId, B);
		await kickMember(db, lobbyId, B, A);
		await new Promise((r) => setTimeout(r, 200));
		expect(received.length).toBe(before);

		unsubscribe();
		expect(hub.subscriberCount(lobbyId)).toBe(0);
	});
});
