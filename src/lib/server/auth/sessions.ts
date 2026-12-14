import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { Db } from '../db/client';
import { allowedUsers, sessions, users } from '../db/schema';

export const SESSION_COOKIE = 'rng_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Sliding expiry: extend once less than this much time is left, so we don't write on every request. */
const RENEW_WHEN_LEFT_MS = 15 * 24 * 60 * 60 * 1000;

export type SessionUser = {
	steamId: string;
	personaName: string;
	avatarUrl: string | null;
	isAdmin: boolean;
};

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Db, steamId: string, now = new Date()) {
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
	await db.insert(sessions).values({ id: hashToken(token), steamId, expiresAt });
	return { token, expiresAt };
}

/**
 * Resolves a cookie token to its user. Joins the allow-list, so a user who was removed from it
 * has no valid session even if a row were left behind. Returns `renewedUntil` when the sliding
 * expiry moved and the cookie must be re-sent.
 */
export async function validateSession(
	db: Db,
	token: string,
	now = new Date()
): Promise<{ user: SessionUser; renewedUntil: Date | null } | null> {
	const id = hashToken(token);
	const [row] = await db
		.select({
			expiresAt: sessions.expiresAt,
			steamId: users.steamId,
			personaName: users.personaName,
			avatarUrl: users.avatarUrl,
			isAdmin: allowedUsers.isAdmin
		})
		.from(sessions)
		.innerJoin(users, eq(users.steamId, sessions.steamId))
		.innerJoin(allowedUsers, eq(allowedUsers.steamId, sessions.steamId))
		.where(and(eq(sessions.id, id), gt(sessions.expiresAt, now)))
		.limit(1);

	if (!row) {
		await db.delete(sessions).where(eq(sessions.id, id));
		return null;
	}

	let renewedUntil: Date | null = null;
	if (row.expiresAt.getTime() - now.getTime() < RENEW_WHEN_LEFT_MS) {
		renewedUntil = new Date(now.getTime() + SESSION_TTL_MS);
		await db.update(sessions).set({ expiresAt: renewedUntil }).where(eq(sessions.id, id));
	}

	const user: SessionUser = {
		steamId: row.steamId,
		personaName: row.personaName,
		avatarUrl: row.avatarUrl,
		isAdmin: row.isAdmin
	};
	return { user, renewedUntil };
}

export async function deleteSession(db: Db, token: string) {
	await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}
