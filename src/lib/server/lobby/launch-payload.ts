// Pure: a ready lobby → the G5API team and match payloads. Shapes are the generated ones.
import type { G5MatchInput, G5TeamInput } from '../g5api/client';
import { MAPS_IN_SERIES, type LobbySnapshot, type TeamNo } from '../../lobby/types';

export type PayloadError = 'not_ready' | 'teams_incomplete' | 'wrong_map_count';

const playersOf = (lobby: LobbySnapshot, team: TeamNo) =>
	lobby.members.filter((m) => m.role === 'player' && m.team === team);

/** G5API spectator/team entries can't contain ";" in names (it separates id and name). */
const clean = (name: string) => name.replace(/[;\r\n]/g, ' ').trim() || 'player';

/**
 * The team name as the game server will show it. MatchZy keeps only letters, digits, spaces, "_"
 * and "-" (RemoveSpecialCharacters), and an empty name would leave the team unnamed in-game.
 */
export function serverTeamName(name: string | undefined, team: TeamNo): string {
	const kept = (name ?? '')
		.replace(/[^\p{L}0-9 _-]/gu, '')
		.replace(/\s+/g, ' ')
		.trim();
	return kept || (team === 1 ? 'Team A' : 'Team B');
}

/** A fresh team per match: the roster keyed by SteamID64, the draft captain marked. */
export function teamPayload(lobby: LobbySnapshot, team: TeamNo): G5TeamInput {
	return {
		name: serverTeamName(lobby.teams?.[team], team),
		public_team: 0,
		auth_name: Object.fromEntries(
			playersOf(lobby, team).map((p) => [
				p.steamId,
				{ name: clean(p.personaName), captain: p.isCaptain ? 1 : 0, coach: 0 }
			])
		)
	};
}

/**
 * G5API `map_sides`: per map, which side team 1 starts on, or knife. Our maps record the side
 * chosen and the team that starts on it. MatchZy accepts team1_ct, team1_t, team2_ct, team2_t
 * and knife, and refuses the whole match on anything else.
 */
export function mapSide(m: LobbySnapshot['maps'][number]): 'team1_ct' | 'team1_t' | 'knife' {
	if (m.side === 'knife' || !m.sideTeam) return 'knife';
	const team1Side = m.sideTeam === 1 ? m.side : m.side === 'ct' ? 't' : 'ct';
	return team1Side === 'ct' ? 'team1_ct' : 'team1_t';
}

export function checkLaunchable(lobby: LobbySnapshot): PayloadError | null {
	if (lobby.state !== 'ready') return 'not_ready';
	if (
		!lobby.teams ||
		playersOf(lobby, 1).length !== lobby.teamSize ||
		playersOf(lobby, 2).length !== lobby.teamSize
	) {
		return 'teams_incomplete';
	}
	if (lobby.maps.length !== MAPS_IN_SERIES[lobby.series]) return 'wrong_map_count';
	return null;
}

/**
 * The match: in-game veto off, maps in the order the web veto (or the lobby admin) produced, with
 * their sides; spectators and team size from the lobby.
 */
export function matchPayload(
	lobby: LobbySnapshot,
	teamIds: Record<TeamNo, number>,
	serverId: number
): G5MatchInput {
	const spectators = lobby.members.filter((m) => m.role === 'spectator');
	return {
		server_id: serverId,
		team1_id: teamIds[1],
		team2_id: teamIds[2],
		max_maps: lobby.maps.length === 3 ? 3 : 1,
		title: `RNG ${lobby.code} · Map {MAPNUMBER} of {MAXMAPS}`,
		skip_veto: 1,
		veto_mappool: lobby.maps.map((m) => m.name).join(' '),
		map_sides: lobby.maps.map(mapSide).join(','),
		side_type: 'standard',
		is_pug: true,
		wingman: lobby.wingman,
		players_per_team: lobby.teamSize,
		min_players_to_ready: lobby.teamSize,
		min_spectators_to_ready: 0,
		spectator_auths: Object.fromEntries(
			spectators.map((s, i) => [String(i), `${s.steamId};${clean(s.personaName)}`])
		),
		enforce_teams: 1,
		private_match: 0,
		game: 'cs2'
	};
}
