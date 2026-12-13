import type { Db } from '../db/client';
import { users } from '../db/schema';
import { isAllowed } from './allowlist';
import { createSession } from './sessions';
import type { SteamProfile } from './steam-api';

/**
 * Everything after the identity is proven (by Steam, or the test stub): allow-list check,
 * profile upsert, new session. Returns null when the SteamID64 is not on the list; in that case
 * nothing is written and no session exists.
 */
export async function completeLogin(
	db: Db,
	steamId: string,
	profile: SteamProfile | null,
	now = new Date()
): Promise<{ token: string; expiresAt: Date } | null> {
	if (!(await isAllowed(db, steamId))) return null;

	await db
		.insert(users)
		.values({
			steamId,
			personaName: profile?.personaName ?? steamId,
			avatarUrl: profile?.avatarUrl ?? null,
			lastLoginAt: now
		})
		.onConflictDoUpdate({
			target: users.steamId,
			// Keep the cached profile when this login had no fresh one (no key, Steam down).
			set: profile
				? { personaName: profile.personaName, avatarUrl: profile.avatarUrl, lastLoginAt: now }
				: { lastLoginAt: now }
		});

	return createSession(db, steamId, now);
}
