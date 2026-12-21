// Drizzle schema. Tables are added milestone by milestone (see CLAUDE.md → Data model).
// SteamID64s are always stored as text, never as a JS number.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	customType,
	index,
	integer,
	pgEnum,
	pgTable,
	primaryKey,
	serial,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';

const timestamps = {
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true })
		.notNull()
		.defaultNow()
		.$onUpdate(() => new Date())
};

/** The allow-list. Only these SteamID64s may sign in. */
export const allowedUsers = pgTable('allowed_users', {
	steamId: text('steam_id').primaryKey(),
	note: text('note'),
	isAdmin: boolean('is_admin').notNull().default(false),
	...timestamps
});

/** Profile cache, upserted from GetPlayerSummaries on each sign-in. */
export const users = pgTable('users', {
	steamId: text('steam_id').primaryKey(),
	personaName: text('persona_name').notNull(),
	avatarUrl: text('avatar_url'),
	lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
	...timestamps
});

/** Server-side sessions. `id` is the SHA-256 of the cookie token; the token itself is never stored. */
export const sessions = pgTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		steamId: text('steam_id')
			.notNull()
			.references(() => users.steamId, { onDelete: 'cascade' }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		...timestamps
	},
	(t) => [index('sessions_steam_id_idx').on(t.steamId)]
);

export const lobbyState = pgEnum('lobby_state', [
	'open',
	'teams',
	'maps',
	'ready',
	'launched',
	'cancelled'
]);
export const lobbyRole = pgEnum('lobby_role', ['player', 'spectator']);
export const teamMode = pgEnum('team_mode', ['random', 'draft']);
export const pickOrder = pgEnum('pick_order', ['alternate', 'snake']);
export const series = pgEnum('series', ['bo1', 'bo3']);
export const mapMode = pgEnum('map_mode', ['fixed', 'veto']);
export const vetoAction = pgEnum('veto_action', ['ban', 'pick', 'side', 'decider']);
export const side = pgEnum('side', ['ct', 't', 'knife']);
/** How a veto step was decided: the lobby admin (fixed maps), a captain, a team vote, or the timer. */
export const vetoMethod = pgEnum('veto_method', ['admin', 'captain', 'vote', 'random']);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** The map pool, editable by site admins. `active` = 5v5 pool, `wingman` = 2v2 Wingman pool. */
export const maps = pgTable(
	'maps',
	{
		id: serial('id').primaryKey(),
		name: text('name').notNull().unique(),
		displayName: text('display_name').notNull(),
		active: boolean('active').notNull().default(false),
		wingman: boolean('wingman').notNull().default(false),
		sortOrder: integer('sort_order').notNull().default(0),
		/** Optional screenshot (WebP, resized): imported from cs2-map-icons or uploaded. */
		image: bytea('image'),
		imageType: text('image_type'),
		/** Bumped on every image change; part of the image URL so browsers can cache forever. */
		imageVersion: integer('image_version').notNull().default(0),
		/** Where the screenshot came from: 'cs2-map-icons' (imported) or 'upload' (site admin). */
		imageSource: text('image_source'),
		/** Small map emblem, imported from cs2-map-icons. */
		icon: bytea('icon'),
		iconVersion: integer('icon_version').notNull().default(0),
		...timestamps
	},
	(t) => [index('maps_sort_idx').on(t.sortOrder)]
);

export const lobbies = pgTable(
	'lobbies',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		code: text('code').notNull(),
		adminSteamId: text('admin_steam_id')
			.notNull()
			.references(() => users.steamId),
		state: lobbyState('state').notNull().default('open'),
		teamSize: integer('team_size').notNull().default(5),
		spectatorSlots: integer('spectator_slots').notNull().default(2),
		teamMode: teamMode('team_mode').notNull().default('random'),
		pickOrder: pickOrder('pick_order').notNull().default('alternate'),
		series: series('series').notNull().default('bo1'),
		mapMode: mapMode('map_mode').notNull().default('fixed'),
		/** 2v2 only: play in Wingman mode with the Wingman map pool. */
		wingman: boolean('wingman').notNull().default(false),
		/** Draft only: the team whose captain picks first (coin flip at draft start). */
		firstPick: integer('first_pick'),
		/**
		 * Team names the lobby admin chose. They outlive the teams themselves (reset, re-roll, a
		 * player leaving), and replace the defaults whenever teams form.
		 */
		team1Name: text('team1_name'),
		team2Name: text('team2_name'),
		/** Veto only: the team that won the coin flip and acts as Team A. */
		vetoTeamA: integer('veto_team_a'),
		/** Veto only: the map pool, frozen when the veto starts (in pool order). */
		vetoPool: integer('veto_pool').array(),
		/** Veto only: when the current step's timer runs out; null when no veto step is running. */
		vetoDeadline: timestamp('veto_deadline', { withTimezone: true }),
		/** Launch: the G5API server chosen, and how players reach it (cached from G5API at launch). */
		serverId: integer('server_id'),
		serverName: text('server_name'),
		serverAddress: text('server_address'),
		/** Launch: the match created in G5API (set as soon as G5API returns it). */
		g5MatchId: integer('g5_match_id'),
		/** Launch in progress since (a claim that expires, so a crash can't wedge the lobby). */
		launchStartedAt: timestamp('launch_started_at', { withTimezone: true }),
		/** The last launch failure, shown to the lobby until the next attempt. */
		launchError: text('launch_error'),
		/** Increments on every change: optimistic concurrency and client resync. */
		version: integer('version').notNull().default(1),
		...timestamps
	},
	(t) => [
		// Codes are unique among lobbies that are still in play; finished ones free their code.
		uniqueIndex('lobbies_code_active_idx')
			.on(t.code)
			.where(sql`${t.state} not in ('launched', 'cancelled')`),
		index('lobbies_code_idx').on(t.code),
		check('lobbies_team_size_check', sql`${t.teamSize} between 2 and 5`),
		check('lobbies_spectator_slots_check', sql`${t.spectatorSlots} between 0 and 10`),
		check('lobbies_first_pick_check', sql`${t.firstPick} in (1, 2)`),
		check('lobbies_veto_team_a_check', sql`${t.vetoTeamA} in (1, 2)`),
		// The timer sweep looks for due steps.
		index('lobbies_veto_deadline_idx')
			.on(t.vetoDeadline)
			.where(sql`${t.vetoDeadline} is not null`)
	]
);

export const lobbyMembers = pgTable(
	'lobby_members',
	{
		lobbyId: uuid('lobby_id')
			.notNull()
			.references(() => lobbies.id, { onDelete: 'cascade' }),
		steamId: text('steam_id')
			.notNull()
			.references(() => users.steamId),
		role: lobbyRole('role').notNull().default('player'),
		/** 1 or 2 once teams are formed; null in setup. */
		team: integer('team'),
		isCaptain: boolean('is_captain').notNull().default(false),
		/** Draft only: order in which this player was picked (captains have none). */
		pickIndex: integer('pick_index'),
		joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
		...timestamps
	},
	(t) => [
		primaryKey({ columns: [t.lobbyId, t.steamId] }),
		index('lobby_members_steam_id_idx').on(t.steamId),
		check('lobby_members_team_check', sql`${t.team} in (1, 2)`)
	]
);

/** Per-lobby team names (and later the G5API team id). Exists once teams are formed. */
export const lobbyTeams = pgTable(
	'lobby_teams',
	{
		lobbyId: uuid('lobby_id')
			.notNull()
			.references(() => lobbies.id, { onDelete: 'cascade' }),
		team: integer('team').notNull(),
		name: text('name').notNull(),
		g5TeamId: integer('g5_team_id'),
		...timestamps
	},
	(t) => [
		primaryKey({ columns: [t.lobbyId, t.team] }),
		check('lobby_teams_team_check', sql`${t.team} in (1, 2)`)
	]
);

/**
 * Map selection log, append-only. Fixed mode writes one `pick` per chosen map; the veto (M5) writes
 * its bans/picks/sides here too. The final map list is replayed from it.
 */
export const vetoSteps = pgTable(
	'veto_steps',
	{
		lobbyId: uuid('lobby_id')
			.notNull()
			.references(() => lobbies.id, { onDelete: 'cascade' }),
		idx: integer('idx').notNull(),
		/** The acting team, or null for lobby-admin choices (fixed mode). */
		team: integer('team'),
		action: vetoAction('action').notNull(),
		mapId: integer('map_id')
			.notNull()
			.references(() => maps.id),
		side: side('side'),
		actorSteamId: text('actor_steam_id').references(() => users.steamId),
		method: vetoMethod('method'),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
		...timestamps
	},
	(t) => [
		primaryKey({ columns: [t.lobbyId, t.idx] }),
		check('veto_steps_team_check', sql`${t.team} in (1, 2)`)
	]
);

/** Random-teams veto: each player's (changeable) vote for the step that is running. */
export const vetoVotes = pgTable(
	'veto_votes',
	{
		lobbyId: uuid('lobby_id')
			.notNull()
			.references(() => lobbies.id, { onDelete: 'cascade' }),
		stepIdx: integer('step_idx').notNull(),
		steamId: text('steam_id')
			.notNull()
			.references(() => users.steamId),
		mapId: integer('map_id').references(() => maps.id, { onDelete: 'cascade' }),
		side: side('side'),
		...timestamps
	},
	(t) => [
		primaryKey({ columns: [t.lobbyId, t.stepIdx, t.steamId] }),
		check('veto_votes_one_choice', sql`(${t.mapId} is null) <> (${t.side} is null)`)
	]
);

/** G5API servers that site admins allow lobbies to use. Everything else about a server lives in G5API. */
export const gameServers = pgTable('game_servers', {
	g5ServerId: integer('g5_server_id').primaryKey(),
	displayName: text('display_name').notNull(),
	enabled: boolean('enabled').notNull().default(false),
	/** Removed from RNG's list by a site admin who can't delete it in G5API (not its owner). */
	hidden: boolean('hidden').notNull().default(false),
	/**
	 * The server's address as last seen. G5API only shows addresses to a server's owner and G5API
	 * admins, so RNG keeps its own copy to refuse registering the same server twice.
	 */
	host: text('host'),
	port: integer('port'),
	...timestamps
});

/** Audit log of every G5API call made during a launch. */
export const g5apiCalls = pgTable(
	'g5api_calls',
	{
		id: serial('id').primaryKey(),
		lobbyId: uuid('lobby_id').references(() => lobbies.id, { onDelete: 'cascade' }),
		method: text('method').notNull(),
		path: text('path').notNull(),
		/** HTTP status, or null when the request never got an answer. */
		status: integer('status'),
		ms: integer('ms').notNull(),
		error: text('error'),
		...timestamps
	},
	(t) => [index('g5api_calls_lobby_idx').on(t.lobbyId)]
);
