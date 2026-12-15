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
	| 'bad_settings'
	| 'wrong_mode'
	| 'not_full'
	| 'need_two_captains'
	| 'too_many_captains'
	| 'captain_not_player'
	| 'same_captain'
	| 'teams_not_formed'
	| 'not_in_draft'
	| 'draft_complete'
	| 'not_captain'
	| 'not_your_turn'
	| 'not_in_pool'
	| 'already_picked'
	| 'already_in_setup'
	| 'bad_name'
	| 'bad_transition'
	| 'teams_incomplete'
	| 'wrong_map_mode'
	| 'wrong_map_count'
	| 'duplicate_map'
	| 'map_not_in_pool'
	| 'wingman_needs_2v2'
	| 'veto_pool_size'
	| 'veto_wingman_bo1'
	| 'veto_not_running'
	| 'veto_already_started'
	| 'veto_step_over'
	| 'not_veto_captain'
	| 'map_unavailable'
	| 'bad_choice'
	| 'g5_not_configured'
	| 'g5_not_connected'
	| 'server_not_enabled'
	| 'server_unavailable'
	| 'launching'
	| 'launch_failed'
	| 'test_players_off'
	| 'no_test_players';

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
	bad_settings: 'Invalid settings.',
	wrong_mode: "That doesn't apply to this lobby's team mode.",
	not_full: 'Every player slot must be filled first. Lower the team size or wait for players.',
	need_two_captains: 'Pick exactly two captains first.',
	too_many_captains: 'There are already two captains. Remove one first.',
	captain_not_player: 'Captains must be players, not spectators.',
	same_captain: 'The two captains must be different players.',
	teams_not_formed: 'Shuffle the teams first.',
	not_in_draft: 'No draft is running.',
	draft_complete: 'The draft is already complete.',
	not_captain: 'Only captains pick players.',
	not_your_turn: "It's not your turn.",
	not_in_pool: "That player can't be picked.",
	already_picked: 'That player was already picked.',
	already_in_setup: 'The lobby is already in setup.',
	bad_name: 'Team names must be 1–32 characters.',
	bad_transition: "The lobby can't move to that state from here.",
	teams_incomplete: 'Finish the teams first (lock them, or complete the draft).',
	wrong_map_mode: "That doesn't apply to this lobby's map mode.",
	wrong_map_count: 'Choose exactly 1 map for a BO1 or 3 maps for a BO3.',
	duplicate_map: 'Each map can only be chosen once.',
	map_not_in_pool: "That map isn't in the pool for this lobby.",
	wingman_needs_2v2: 'Wingman is only for 2v2 lobbies.',
	veto_pool_size:
		'The veto needs exactly 7 maps in the 5v5 pool (2 or more for Wingman). Ask a site admin to adjust the pool, or use fixed maps.',
	veto_wingman_bo1: 'The Wingman veto is BO1 only. Use fixed maps for a Wingman BO3.',
	veto_not_running: 'No map veto is running.',
	veto_already_started: 'The veto has already started.',
	veto_step_over: 'That step is already over.',
	not_veto_captain: "Only your team's captain acts in the veto.",
	map_unavailable: 'That map is already banned or picked.',
	bad_choice: "That choice doesn't fit this step.",
	g5_not_configured: 'G5API is not configured on this server (G5API_URL).',
	g5_not_connected: 'Connect to G5API first: launching runs as your own G5API account.',
	server_not_enabled:
		'That server is not enabled for lobbies. A site admin can enable it under Servers.',
	server_unavailable: 'That server is in use or no longer available in G5API. Pick another one.',
	launching: 'A launch is already in progress.',
	launch_failed: 'The launch failed.',
	test_players_off: 'Test players are turned off on this server (TEST_PLAYERS=on enables them).',
	no_test_players: 'No test players are free right now. Remove some from other lobbies first.'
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
