// Signing in: G5API runs the Steam sign-in and sends the browser back to RNG (its CLIENTHOME
// points at /g5api/connected).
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

export type SignInOutcome = 'signed_in' | 'unreachable' | 'not_listed' | 'incomplete';

/** What to make of G5API sending the browser back. `loginError` is G5API's query parameter. */
export function signInOutcome(
	signedIn: boolean,
	g5Unreachable: boolean,
	loginError: string | null
): SignInOutcome {
	if (signedIn) return 'signed_in';
	if (g5Unreachable) return 'unreachable';
	return loginError === 'not_allowed' ? 'not_listed' : 'incomplete';
}
