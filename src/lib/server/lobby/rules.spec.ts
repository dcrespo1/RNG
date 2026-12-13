import { describe, expect, it } from 'vitest';
import { checkOpen, countRoles, decideJoinRole, nextAdmin, validateSettings } from './rules';

const lobby = { teamSize: 2, spectatorSlots: 1 }; // 4 players + 1 spectator

describe('decideJoinRole', () => {
	it('fills player slots first, then spectator slots, then reports full', () => {
		expect(decideJoinRole(lobby, { players: 3, spectators: 0 })).toEqual({ role: 'player' });
		expect(decideJoinRole(lobby, { players: 4, spectators: 0 })).toEqual({ role: 'spectator' });
		expect(decideJoinRole(lobby, { players: 4, spectators: 1 })).toEqual({ error: 'full' });
	});

	it('honours an explicit role or refuses it', () => {
		expect(decideJoinRole(lobby, { players: 0, spectators: 0 }, 'spectator')).toEqual({
			role: 'spectator'
		});
		expect(decideJoinRole(lobby, { players: 4, spectators: 0 }, 'player')).toEqual({
			error: 'role_full'
		});
		expect(decideJoinRole(lobby, { players: 0, spectators: 1 }, 'spectator')).toEqual({
			error: 'role_full'
		});
	});

	it('handles zero spectator slots', () => {
		expect(
			decideJoinRole({ teamSize: 2, spectatorSlots: 0 }, { players: 4, spectators: 0 })
		).toEqual({ error: 'full' });
	});
});

describe('checkOpen', () => {
	it('allows only open lobbies', () => {
		expect(checkOpen('open')).toBeNull();
		expect(checkOpen('cancelled')).toBe('cancelled');
		for (const s of ['teams', 'maps', 'ready', 'launched'] as const)
			expect(checkOpen(s)).toBe('not_open');
	});
});

describe('validateSettings', () => {
	const none = { players: 0, spectators: 0 };
	it('accepts 2v2 to 5v5 and 0 to 10 spectators', () => {
		expect(validateSettings({ teamSize: 2, spectatorSlots: 0 }, none)).toBeNull();
		expect(validateSettings({ teamSize: 5, spectatorSlots: 10 }, none)).toBeNull();
	});
	it.each([
		{ teamSize: 1, spectatorSlots: 2 },
		{ teamSize: 6, spectatorSlots: 2 },
		{ teamSize: 5, spectatorSlots: -1 },
		{ teamSize: 5, spectatorSlots: 11 },
		{ teamSize: 2.5, spectatorSlots: 2 }
	])('rejects %j', (s) => expect(validateSettings(s, none)).toBe('bad_settings'));
	it('refuses to shrink below the people already in the lobby', () => {
		expect(
			validateSettings({ teamSize: 2, spectatorSlots: 2 }, { players: 5, spectators: 0 })
		).toBe('too_many_players');
		expect(
			validateSettings({ teamSize: 5, spectatorSlots: 1 }, { players: 0, spectators: 2 })
		).toBe('too_many_spectators');
	});
});

describe('countRoles / nextAdmin', () => {
	it('counts roles', () => {
		expect(countRoles([{ role: 'player' }, { role: 'spectator' }, { role: 'player' }])).toEqual({
			players: 2,
			spectators: 1
		});
	});
	it('hands admin to the longest-present remaining member', () => {
		const t = (s: number) => new Date(2026, 0, 1, 0, 0, s);
		const ms = [
			{ steamId: 'a', joinedAt: t(0) },
			{ steamId: 'c', joinedAt: t(2) },
			{ steamId: 'b', joinedAt: t(1) }
		];
		expect(nextAdmin(ms, 'a')).toBe('b');
		expect(nextAdmin([{ steamId: 'a', joinedAt: t(0) }], 'a')).toBeNull();
	});
});
