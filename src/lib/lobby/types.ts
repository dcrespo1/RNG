// Shared by server and browser: the lobby state every viewer receives (page load and SSE).

export const LOBBY_STATES = ['open', 'teams', 'maps', 'ready', 'launched', 'cancelled'] as const;
export type LobbyState = (typeof LOBBY_STATES)[number];
export type LobbyRole = 'player' | 'spectator';
export type TeamNo = 1 | 2;
export type TeamMode = 'random' | 'draft';
export type PickOrder = 'alternate' | 'snake';
export const TEAM_NAME_MAX = 32;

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
	/** In join order. */
	members: LobbyMember[];
	/** Team names, once teams are formed (random shuffle or draft start). */
	teams: Record<TeamNo, string> | null;
	/** While the lobby is in a draft: whose captain is picking (null once every player is picked). */
	draft: { onTheClock: TeamNo | null; firstPick: TeamNo } | null;
};

/** Lobbies in these states still hold their code and their members. */
export const ACTIVE_STATES: readonly LobbyState[] = ['open', 'teams', 'maps', 'ready'];
