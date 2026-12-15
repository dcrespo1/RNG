// "Connect to G5API": the member signs into G5API through Steam once (G5API's own login), and
// G5API sends them back to RNG (its CLIENTHOME points at /g5api/connected).
import type { Cookies } from '@sveltejs/kit';
import { isSecure, safeNext } from '../auth/index';

/** Where to return after G5API's sign-in. G5API's redirect can't carry it, so RNG keeps it. */
export const G5_NEXT_COOKIE = 'rng_g5_next';

export function rememberNext(cookies: Cookies, next: string | null, url: URL) {
	cookies.set(G5_NEXT_COOKIE, safeNext(next), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure(url),
		maxAge: 10 * 60
	});
}

export function takeNext(cookies: Cookies, url: URL): string {
	const next = safeNext(cookies.get(G5_NEXT_COOKIE));
	cookies.delete(G5_NEXT_COOKIE, { path: '/', secure: isSecure(url) });
	return next;
}
