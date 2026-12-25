// Builds G5API clients from env. Routes use this; services take a G5Api argument, so tests can
// hand them a client backed by a fake fetch.
//
// RNG holds no G5API credentials. Every call acts as the signed-in member, by forwarding their
// own G5API session cookie (set by G5API's Steam login on the same hostname as RNG).
import { G5API_PUBLIC_URL, G5API_URL } from '$app/env/private';
import { createG5Api, type G5Api, type G5ApiOptions } from './client';

export { G5ApiError, G5_SESSION_COOKIE, type G5Api, type G5Call, type G5Server } from './client';

/** A client acting as the owner of `session` (their G5API cookie). */
export function g5api(session: string, opts: G5ApiOptions = {}): G5Api {
	return createG5Api({ baseUrl: G5API_URL, session }, opts);
}

/** A client acting as the signed-in member. Guard the route first: it throws without a session. */
export function memberG5api(locals: App.Locals, opts: G5ApiOptions = {}): G5Api {
	if (!locals.g5Session) throw new Error('No G5API session: the request is not signed in.');
	return g5api(locals.g5Session, opts);
}

/**
 * A client without anyone's session, for G5API's public endpoints only (GET /matches): the server
 * panel asks which servers are busy without acting as anyone.
 */
export function g5apiPublic(opts: G5ApiOptions = {}): G5Api {
	return createG5Api({ baseUrl: G5API_URL, session: null }, opts);
}

/** Where browsers start G5API's Steam sign-in. */
export function g5LoginUrl(): string {
	return `${(G5API_PUBLIC_URL ?? G5API_URL).replace(/\/+$/, '')}/auth/steam`;
}

/** Where browsers sign out of G5API. */
export const g5LogoutUrl = () => g5LoginUrl().replace(/\/auth\/steam$/, '/logout');
