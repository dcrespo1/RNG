// Pure lobby rules: no DB access. The service loads state, asks these, then writes.
import { SPECTATOR_SLOTS, TEAM_SIZE, type LobbyRole, type LobbyState } from '../../lobby/types';

export type LobbyError =
	| 'not_found'
	| 'not_open'
	| 'cancelled'
	| 'full'
	| 'role_full'
	| 'in_other_lobby'
	| 'not_member'
	| 'not_lobby_admin'
	| 'cannot_kick_self'
	| 'stale'
	| 'too_many_players'
	| 'too_many_spectators'
	| 'bad_settings';

export const lobbyErrorMessages: Record<LobbyError, string> = {
	not_found: 'No lobby with that code.',
	not_open: 'This lobby is no longer taking players.',
	cancelled: 'This lobby was cancelled.',
	full: 'This lobby is full.',
	role_full: 'No free slot for that role.',
	in_other_lobby: "You're already in another lobby. Leave it first.",
	not_member: "You're not in this lobby.",
	not_lobby_admin: 'Only the lobby admin can do that.',
	cannot_kick_self: "You can't kick yourself. Leave or cancel instead.",
	stale: 'The lobby changed while you were editing. Check the new settings and try again.',
	too_many_players: 'More players are in the lobby than that team size allows.',
	too_many_spectators: 'More spectators are in the lobby than that allows.',
	bad_settings: 'Invalid settings.'
};

type Counts = { players: number; spectators: number };
type Capacity = { teamSize: number; spectatorSlots: number };

export const playerSlots = (l: Pick<Capacity, 'teamSize'>) => l.teamSize * 2;

export function countRoles(members: { role: LobbyRole }[]): Counts {
	let players = 0;
	for (const m of members) if (m.role === 'player') players++;
	return { players, spectators: members.length - players };
}

/** State gate shared by join and role changes. */
export function checkOpen(state: LobbyState): LobbyError | null {
	if (state === 'cancelled') return 'cancelled';
	if (state !== 'open') return 'not_open';
	return null;
}

/**
 * Which role a newcomer gets. With no preference: a player slot if one is free, else a spectator
 * slot. With a preference: that role or an error.
 */
export function decideJoinRole(
	lobby: Capacity,
	counts: Counts,
	preferred?: LobbyRole
): { role: LobbyRole } | { error: LobbyError } {
	const playerFree = counts.players < playerSlots(lobby);
	const specFree = counts.spectators < lobby.spectatorSlots;
	if (preferred === 'player') return playerFree ? { role: 'player' } : { error: 'role_full' };
	if (preferred === 'spectator') return specFree ? { role: 'spectator' } : { error: 'role_full' };
	if (playerFree) return { role: 'player' };
	if (specFree) return { role: 'spectator' };
	return { error: 'full' };
}

export function validateSettings(next: Capacity, counts: Counts): LobbyError | null {
	if (
		!Number.isInteger(next.teamSize) ||
		next.teamSize < TEAM_SIZE.min ||
		next.teamSize > TEAM_SIZE.max ||
		!Number.isInteger(next.spectatorSlots) ||
		next.spectatorSlots < SPECTATOR_SLOTS.min ||
		next.spectatorSlots > SPECTATOR_SLOTS.max
	) {
		return 'bad_settings';
	}
	if (counts.players > playerSlots(next)) return 'too_many_players';
	if (counts.spectators > next.spectatorSlots) return 'too_many_spectators';
	return null;
}

/** Who becomes lobby admin when the admin leaves: the longest-present remaining member. */
export function nextAdmin(
	members: { steamId: string; joinedAt: Date }[],
	leaving: string
): string | null {
	const rest = members
		.filter((m) => m.steamId !== leaving)
		.sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
	return rest[0]?.steamId ?? null;
}
