// Drizzle schema. Tables are added milestone by milestone (see CLAUDE.md → Data model).
// SteamID64s are always stored as text, never as a JS number.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	index,
	integer,
	pgEnum,
	pgTable,
	primaryKey,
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
		check('lobbies_spectator_slots_check', sql`${t.spectatorSlots} between 0 and 10`)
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
		joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
		...timestamps
	},
	(t) => [
		primaryKey({ columns: [t.lobbyId, t.steamId] }),
		index('lobby_members_steam_id_idx').on(t.steamId)
	]
);
