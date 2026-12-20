import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { allowedUsers, sessions, users } from '../db/schema';

export async function isAllowed(db: Db, steamId: string) {
	const [row] = await db
		.select({ steamId: allowedUsers.steamId })
		.from(allowedUsers)
		.where(eq(allowedUsers.steamId, steamId));
	return !!row;
}

export function listAllowed(db: Db) {
	return db
		.select({
			steamId: allowedUsers.steamId,
			note: allowedUsers.note,
			isAdmin: allowedUsers.isAdmin,
			addedAt: allowedUsers.createdAt,
			personaName: users.personaName,
			avatarUrl: users.avatarUrl,
			lastLoginAt: users.lastLoginAt
		})
		.from(allowedUsers)
		.leftJoin(users, eq(users.steamId, allowedUsers.steamId))
		.orderBy(asc(allowedUsers.createdAt));
}

export type AllowlistError = 'already_listed' | 'not_listed' | 'self' | 'last_admin';

export async function addAllowed(
	db: Db,
	entry: { steamId: string; note?: string | null; isAdmin?: boolean }
): Promise<{ ok: true } | { ok: false; error: AllowlistError }> {
	const inserted = await db
		.insert(allowedUsers)
		.values({ steamId: entry.steamId, note: entry.note || null, isAdmin: !!entry.isAdmin })
		.onConflictDoNothing()
		.returning({ steamId: allowedUsers.steamId });
	return inserted.length ? { ok: true } : { ok: false, error: 'already_listed' };
}

/**
 * Removes a SteamID64 from the allow-list and ends all of its sessions in the same transaction.
 * Refuses to remove the acting admin or the last admin, so the site can't be locked out.
 */
export async function removeAllowed(
	db: Db,
	steamId: string,
	actingSteamId: string
): Promise<{ ok: true } | { ok: false; error: AllowlistError }> {
	if (steamId === actingSteamId) return { ok: false, error: 'self' };
	return db.transaction(async (tx) => {
		const [target] = await tx
			.select({ isAdmin: allowedUsers.isAdmin })
			.from(allowedUsers)
			.where(eq(allowedUsers.steamId, steamId))
			.for('update');
		if (!target) return { ok: false as const, error: 'not_listed' as const };
		if (target.isAdmin) {
			const admins = await tx
				.select({ steamId: allowedUsers.steamId })
				.from(allowedUsers)
				.where(eq(allowedUsers.isAdmin, true))
				.for('update');
			if (admins.length <= 1) return { ok: false as const, error: 'last_admin' as const };
		}
		await tx.delete(allowedUsers).where(eq(allowedUsers.steamId, steamId));
		await tx.delete(sessions).where(eq(sessions.steamId, steamId));
		return { ok: true as const };
	});
}

/**
 * Edits an allow-list entry: its note, its site-admin flag, and its SteamID64. Admin status is
 * read from the list on every request, so a change applies at once. Changing the SteamID64 ends
 * the old account's sessions (it is no longer on the list). The acting admin can't change their
 * own SteamID64 or admin flag, and the last admin can't be demoted, so the site can't be locked out.
 */
export async function updateAllowed(
	db: Db,
	steamId: string,
	changes: { steamId: string; note?: string | null; isAdmin: boolean },
	actingSteamId: string
): Promise<{ ok: true } | { ok: false; error: AllowlistError }> {
	return db.transaction(async (tx) => {
		const [target] = await tx
			.select({ isAdmin: allowedUsers.isAdmin })
			.from(allowedUsers)
			.where(eq(allowedUsers.steamId, steamId))
			.for('update');
		if (!target) return { ok: false as const, error: 'not_listed' as const };
		const renamed = changes.steamId !== steamId;
		if (steamId === actingSteamId && (renamed || !changes.isAdmin)) {
			return { ok: false as const, error: 'self' as const };
		}
		if (target.isAdmin && !changes.isAdmin) {
			const admins = await tx
				.select({ steamId: allowedUsers.steamId })
				.from(allowedUsers)
				.where(eq(allowedUsers.isAdmin, true))
				.for('update');
			if (admins.length <= 1) return { ok: false as const, error: 'last_admin' as const };
		}
		if (renamed) {
			const [taken] = await tx
				.select({ steamId: allowedUsers.steamId })
				.from(allowedUsers)
				.where(eq(allowedUsers.steamId, changes.steamId));
			if (taken) return { ok: false as const, error: 'already_listed' as const };
		}
		await tx
			.update(allowedUsers)
			.set({
				steamId: changes.steamId,
				note: changes.note?.trim() || null,
				isAdmin: changes.isAdmin,
				updatedAt: new Date()
			})
			.where(eq(allowedUsers.steamId, steamId));
		if (renamed) await tx.delete(sessions).where(eq(sessions.steamId, steamId));
		return { ok: true as const };
	});
}

/** First boot: when the allow-list is empty, seed it with the ADMIN_STEAM_IDS as admins. */
export async function seedAdminsIfEmpty(db: Db, adminIds: string[]): Promise<number> {
	if (!adminIds.length) return 0;
	const [any] = await db.select({ steamId: allowedUsers.steamId }).from(allowedUsers).limit(1);
	if (any) return 0;
	const rows = await db
		.insert(allowedUsers)
		.values(
			adminIds.map((steamId) => ({ steamId, isAdmin: true, note: 'seeded from ADMIN_STEAM_IDS' }))
		)
		.onConflictDoNothing()
		.returning({ steamId: allowedUsers.steamId });
	return rows.length;
}
