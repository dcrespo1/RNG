import type { Cookies } from '@sveltejs/kit';
import type { Db } from '../db/client';
import { G5_SESSION_COOKIE, type G5Api } from '../g5api/client';
import { isSecure } from './index';
import { syncProfile } from './profile';
import { checkSession } from './session';

/** Resolves the request's G5API session cookie into who is making the request. */
export async function authenticate(
	db: Db,
	makeApi: (session: string) => G5Api,
	cookies: Pick<Cookies, 'get' | 'delete'>,
	url: URL
): Promise<App.Locals> {
	const locals: App.Locals = { user: null, g5Session: null, g5Unreachable: false };
	// The health check must not depend on G5API.
	if (url.pathname === '/healthz') return locals;
	const session = cookies.get(G5_SESSION_COOKIE);
	if (!session) return locals;

	const check = await checkSession(makeApi(session));
	if (check.status === 'unreachable') {
		console.warn(`G5API session check failed: ${check.reason}`);
		return { ...locals, g5Unreachable: true };
	}
	if (check.status === 'anonymous') {
		cookies.delete(G5_SESSION_COOKIE, { path: '/', secure: isSecure(url) });
		return locals;
	}
	await syncProfile(db, check.user);
	return { ...locals, user: check.user, g5Session: session };
}
