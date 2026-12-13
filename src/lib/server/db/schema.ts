// Drizzle schema. Tables are added milestone by milestone (see CLAUDE.md → Data model).
// SteamID64s are always stored as text, never as a JS number.
import { boolean, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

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
