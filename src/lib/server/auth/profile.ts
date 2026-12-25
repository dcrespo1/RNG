import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { users } from '../db/schema';
import type { SessionUser } from './session';

/**
 * Keeps the member's users row (which lobbies reference) in step with G5API. Runs on every
 * request, so it only writes when something differs: a write takes a row lock, and would queue
 * behind lobby transactions that lock user rows.
 */
export async function syncProfile(db: Db, { steamId, personaName, avatarUrl }: SessionUser) {
	const [row] = await db
		.select({ personaName: users.personaName, avatarUrl: users.avatarUrl })
		.from(users)
		.where(eq(users.steamId, steamId));
	if (!row) {
		// Another request may insert the same member first.
		await db.insert(users).values({ steamId, personaName, avatarUrl }).onConflictDoNothing();
	} else if (row.personaName !== personaName || row.avatarUrl !== avatarUrl) {
		await db.update(users).set({ personaName, avatarUrl }).where(eq(users.steamId, steamId));
	}
}
