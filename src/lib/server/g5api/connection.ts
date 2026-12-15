// A member's G5API connection: which G5API account their forwarded session cookie belongs to.
// No env access here, so it is unit-tested with a fake fetch.
import type { G5Api, G5SessionUser } from './client';

export type G5Connection =
	| { status: 'unconfigured' }
	/** No G5API session, or it expired: the member must connect (Steam sign-in on G5API). */
	| { status: 'disconnected' }
	/** Signed into G5API as a different Steam account than in RNG. */
	| { status: 'mismatch'; g5User: G5SessionUser }
	| { status: 'unreachable'; message: string }
	| { status: 'connected'; session: string; g5User: G5SessionUser };

/**
 * Asks G5API who `session` belongs to. Only a session for the same SteamID64 as the RNG member
 * counts, so nobody can act through someone else's G5API account.
 */
export async function checkConnection(
	makeApi: (session: string) => G5Api | null,
	session: string | undefined,
	steamId: string
): Promise<G5Connection> {
	if (!session) return { status: 'disconnected' };
	const api = makeApi(session);
	if (!api) return { status: 'unconfigured' };
	try {
		const g5User = await api.whoami();
		if (!g5User) return { status: 'disconnected' };
		if (g5User.steam_id !== steamId) return { status: 'mismatch', g5User };
		return { status: 'connected', session, g5User };
	} catch (e) {
		return { status: 'unreachable', message: (e as Error).message };
	}
}

/** What pages need to show the member's G5API connection (never the session itself). */
export type G5ConnectionView = {
	status: G5Connection['status'];
	/** The G5API account's name, when connected or signed in as someone else. */
	g5Name: string | null;
	message: string | null;
};

export function connectionView(conn: G5Connection): G5ConnectionView {
	return {
		status: conn.status,
		g5Name:
			conn.status === 'connected' || conn.status === 'mismatch'
				? (conn.g5User.name ?? conn.g5User.steam_id ?? null)
				: null,
		message: conn.status === 'unreachable' ? conn.message : null
	};
}
