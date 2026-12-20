import { describe, expect, it } from 'vitest';
import type { LobbySnapshot } from '../../lobby/types';
import {
	checkLaunchable,
	mapSide,
	matchPayload,
	serverTeamName,
	teamPayload
} from './launch-payload';

const map = (name: string, side: 'ct' | 't' | 'knife', sideTeam: 1 | 2 | null = null) => ({
	id: name.length,
	name,
	displayName: name,
	imageVersion: 0,
	iconVersion: 0,
	side,
	sideTeam,
	pickedBy: null
});
const member = (
	steamId: string,
	team: 1 | 2 | null,
	extra: Partial<LobbySnapshot['members'][number]> = {}
) => ({
	steamId,
	personaName: `p${steamId.slice(-2)}`,
	avatarUrl: null,
	role: 'player' as const,
	joinedAt: '2026-12-13T00:00:00Z',
	team,
	isCaptain: false,
	pickIndex: null,
	...extra
});

const lobby: LobbySnapshot = {
	id: 'l',
	code: 'ABC234',
	state: 'ready',
	version: 9,
	adminSteamId: '76561198000000801',
	teamSize: 2,
	spectatorSlots: 2,
	teamMode: 'draft',
	pickOrder: 'alternate',
	series: 'bo3',
	mapMode: 'veto',
	wingman: false,
	maps: [map('de_mirage', 'ct', 2), map('de_nuke', 't', 1), map('de_inferno', 'knife')],
	members: [
		member('76561198000000801', 1, { isCaptain: true }),
		member('76561198000000802', 2, { isCaptain: true, personaName: 'semi;colon' }),
		member('76561198000000803', 1),
		member('76561198000000804', 2),
		member('76561198000000805', null, { role: 'spectator', personaName: 'Watcher' })
	],
	teams: { 1: 'team_p01', 2: 'team_semi' },
	draft: null,
	veto: null,
	launch: { launching: false, error: null, matchId: null, serverName: null, serverAddress: null }
};

describe('map sides', () => {
	it("translates 'team X starts S' into team 1's side", () => {
		expect(mapSide(map('a', 'ct', 1))).toBe('team1_ct');
		expect(mapSide(map('a', 't', 1))).toBe('team1_t');
		expect(mapSide(map('a', 'ct', 2))).toBe('team1_t');
		expect(mapSide(map('a', 't', 2))).toBe('team1_ct');
		expect(mapSide(map('a', 'knife'))).toBe('knife');
	});
});

describe('payloads', () => {
	it('team: roster keyed by SteamID64, captain marked, no ";" in names', () => {
		expect(teamPayload(lobby, 2)).toEqual({
			name: 'team_semi',
			public_team: 0,
			auth_name: {
				'76561198000000802': { name: 'semi colon', captain: 1, coach: 0 },
				'76561198000000804': { name: 'p04', captain: 0, coach: 0 }
			}
		});
	});

	it("team names: the lobby's name, kept to what MatchZy shows, never empty", () => {
		expect(serverTeamName('Los Pollos', 1)).toBe('Los Pollos');
		expect(serverTeamName('team_Dylan-2', 2)).toBe('team_Dylan-2');
		expect(serverTeamName('Ñandú  "B" #1!', 1)).toBe('Ñandú B 1');
		expect(serverTeamName('🔥🔥', 1)).toBe('Team A');
		expect(serverTeamName(undefined, 2)).toBe('Team B');
	});

	it('match: maps in veto order with sides, veto off, spectators and team size', () => {
		expect(matchPayload(lobby, { 1: 101, 2: 102 }, 7)).toMatchInlineSnapshot(`
			{
			  "enforce_teams": 1,
			  "game": "cs2",
			  "is_pug": true,
			  "map_sides": "team1_t,team1_t,knife",
			  "max_maps": 3,
			  "min_players_to_ready": 2,
			  "min_spectators_to_ready": 0,
			  "players_per_team": 2,
			  "private_match": 0,
			  "server_id": 7,
			  "side_type": "standard",
			  "skip_veto": 1,
			  "spectator_auths": {
			    "0": "76561198000000805;Watcher",
			  },
			  "team1_id": 101,
			  "team2_id": 102,
			  "title": "RNG ABC234 · Map {MAPNUMBER} of {MAXMAPS}",
			  "veto_mappool": "de_mirage de_nuke de_inferno",
			  "wingman": false,
			}
		`);
	});

	it('only a complete, ready lobby can launch', () => {
		expect(checkLaunchable(lobby)).toBeNull();
		expect(checkLaunchable({ ...lobby, state: 'maps' })).toBe('not_ready');
		expect(checkLaunchable({ ...lobby, maps: lobby.maps.slice(0, 2) })).toBe('wrong_map_count');
		expect(checkLaunchable({ ...lobby, members: lobby.members.slice(1) })).toBe('teams_incomplete');
	});
});
