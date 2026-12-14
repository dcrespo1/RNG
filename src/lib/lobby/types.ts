// Shared by server and browser: the lobby state every viewer receives (page load and SSE).

export const LOBBY_STATES = ['open', 'teams', 'maps', 'ready', 'launched', 'cancelled'] as const;
export type LobbyState = (typeof LOBBY_STATES)[number];
export type LobbyRole = 'player' | 'spectator';
export type TeamNo = 1 | 2;
export type TeamMode = 'random' | 'draft';
export type PickOrder = 'alternate' | 'snake';
export const TEAM_NAME_MAX = 32;
export type Series = 'bo1' | 'bo3';
export type MapMode = 'fixed' | 'veto';
export type Side = 'ct' | 't' | 'knife';
export const MAPS_IN_SERIES: Record<Series, number> = { bo1: 1, bo3: 3 };
/** Every veto step (captain or team vote) gets this long before the server decides. */
export const VETO_STEP_SECONDS = 10;
export type VetoMethod = 'admin' | 'captain' | 'vote' | 'random';
export type VetoStepAction = 'ban' | 'pick' | 'side';

/** A map as the UI needs it. `imageVersion` 0 = no screenshot. */
export type MapInfo = {
	id: number;
	name: string;
	displayName: string;
	imageVersion: number;
	/** 0 = no emblem. */
	iconVersion: number;
};

/** A map pool entry as offered to lobbies and edited by site admins. */
export type PoolMap = MapInfo & {
	active: boolean;
	wingman: boolean;
	sortOrder: number;
	imageSource: 'cs2-map-icons' | 'upload' | null;
};

export const mapImageUrl = (m: Pick<MapInfo, 'name' | 'imageVersion'>) =>
	m.imageVersion ? `/map-images/${m.name}?v=${m.imageVersion}` : null;
export const mapIconUrl = (m: Pick<MapInfo, 'name' | 'iconVersion'>) =>
	m.iconVersion ? `/map-images/${m.name}/icon?v=${m.iconVersion}` : null;

export const TEAM_SIZE = { min: 2, max: 5, default: 5 } as const;
export const SPECTATOR_SLOTS = { min: 0, max: 10, default: 2 } as const;

export type LobbyMember = {
	steamId: string;
	personaName: string;
	avatarUrl: string | null;
	role: LobbyRole;
	joinedAt: string;
	team: TeamNo | null;
	isCaptain: boolean;
	pickIndex: number | null;
};

export type LobbySnapshot = {
	id: string;
	code: string;
	state: LobbyState;
	version: number;
	adminSteamId: string;
	teamSize: number;
	spectatorSlots: number;
	teamMode: TeamMode;
	pickOrder: PickOrder;
	series: Series;
	mapMode: MapMode;
	wingman: boolean;
	/** The maps to be played, in order, once chosen (fixed) or vetoed. */
	maps: (MapInfo & {
		side: Side;
		/** The team that starts on `side` (null when knife). */
		sideTeam: TeamNo | null;
		/** The team that picked it (null for fixed maps and the decider). */
		pickedBy: TeamNo | null;
	})[];
	/** In join order. */
	members: LobbyMember[];
	/** Team names, once teams are formed (random shuffle or draft start). */
	teams: Record<TeamNo, string> | null;
	/** While the lobby is in a draft: whose captain is picking (null once every player is picked). */
	draft: { onTheClock: TeamNo | null; firstPick: TeamNo } | null;
	/** Once the veto has started (and until it is cleared). */
	veto: VetoView | null;
	launch: {
		/** A launch is running right now. */
		launching: boolean;
		/** Why the last attempt failed (cleared by the next attempt). */
		error: string | null;
		/** Set once G5API created the match. */
		matchId: number | null;
		serverName: string | null;
		/** ip:port, for `connect`. */
		serverAddress: string | null;
	};
};

export type VetoView = {
	/** The coin-flip winner, Team A in the veto order. */
	teamA: TeamNo;
	/** Captains act alone (draft lobbies) or each team votes (random lobbies). */
	mode: 'captain' | 'vote';
	/** The frozen map pool, in pool order. */
	pool: MapInfo[];
	sequence: { team: TeamNo; action: VetoStepAction }[];
	/** The log so far, including the decider once the veto is done. */
	steps: {
		idx: number;
		team: TeamNo | null;
		action: VetoStepAction | 'decider';
		mapId: number;
		side: Side | null;
		method: VetoMethod | null;
		actorSteamId: string | null;
	}[];
	/** The step that is running, or null when the veto is done. */
	current: {
		idx: number;
		team: TeamNo;
		action: VetoStepAction;
		/** For a side step: the map it is for. */
		mapId: number | null;
		/** Milliseconds left when this snapshot was made (clients count down from receipt). */
		msLeft: number;
	} | null;
	/** Team votes for the running step (vote mode). */
	votes: { steamId: string; mapId: number | null; side: 'ct' | 't' | null }[];
};

/** Lobbies in these states still hold their code and their members. */
export const ACTIVE_STATES: readonly LobbyState[] = ['open', 'teams', 'maps', 'ready'];
