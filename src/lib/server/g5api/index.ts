// Builds G5API clients from env. Routes use this; services take a G5Api argument, so tests can
// hand them a client backed by a fake fetch.
//
// RNG holds no G5API credentials. Every call acts as the signed-in member, by forwarding their
// own G5API session cookie (set by G5API's Steam login on the same hostname as RNG).
import type { Cookies } from '@sveltejs/kit';
import { G5API_PUBLIC_URL, G5API_URL } from '$app/env/private';
import { createG5Api, G5_SESSION_COOKIE, type G5Api, type G5ApiOptions } from './client';
import { checkConnection, type G5Connection } from './connection';

export { G5ApiError, G5_SESSION_COOKIE, type G5Api, type G5Call, type G5Server } from './client';
export { connectionView, type G5Connection, type G5ConnectionView } from './connection';

export const g5apiConfigured = () => !!G5API_URL;

/** A client acting as the owner of `session` (their G5API cookie), or null when unconfigured. */
export function g5api(session: string, opts: G5ApiOptions = {}): G5Api | null {
	if (!G5API_URL) return null;
	return createG5Api({ baseUrl: G5API_URL, session }, opts);
}

/**
 * A client without anyone's session, for G5API's public endpoints only (GET /matches): lets RNG
 * show every member which servers are busy without asking them to connect to G5API.
 */
export function g5apiPublic(opts: G5ApiOptions = {}): G5Api | null {
	if (!G5API_URL) return null;
	return createG5Api({ baseUrl: G5API_URL, session: null }, opts);
}

/** Where browsers start G5API's Steam sign-in. */
export function g5LoginUrl(): string | null {
	const base = G5API_PUBLIC_URL ?? G5API_URL;
	return base ? `${base.replace(/\/+$/, '')}/auth/steam` : null;
}

/** Where browsers sign out of G5API. */
export const g5LogoutUrl = () => g5LoginUrl()?.replace(/\/auth\/steam$/, '/logout') ?? null;

/** The member's G5API connection, from the G5API cookie on their request. */
export function g5Connection(cookies: Cookies, steamId: string): Promise<G5Connection> {
	if (!G5API_URL) return Promise.resolve({ status: 'unconfigured' });
	return checkConnection(g5api, cookies.get(G5_SESSION_COOKIE), steamId);
}
