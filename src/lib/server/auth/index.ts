import { error, redirect, type Cookies } from '@sveltejs/kit';
import { SESSION_COOKIE, SESSION_TTL_MS, type SessionUser } from './sessions';

export { SESSION_COOKIE, type SessionUser } from './sessions';

/**
 * Secure only when the request arrived over HTTPS (adapter-node derives the URL from ORIGIN).
 * SvelteKit's default marks cookies Secure on every host but localhost, so a plain-HTTP LAN
 * deployment (http://rng.lan) would have every cookie rejected by the browser.
 */
export function isSecure(url: URL): boolean {
	return url.protocol === 'https:';
}

export function setSessionCookie(cookies: Cookies, url: URL, token: string, expiresAt: Date) {
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure(url),
		expires: expiresAt,
		maxAge: Math.floor(SESSION_TTL_MS / 1000)
	});
}

export function clearSessionCookie(cookies: Cookies, url: URL) {
	cookies.delete(SESSION_COOKIE, { path: '/', secure: isSecure(url) });
}

/** Only same-site paths, so `next` can't be used as an open redirect. */
export function safeNext(next: string | null | undefined): string {
	return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
		? next
		: '/';
}

/**
 * Guard for member-only routes and actions. Anonymous visitors go to the home page to sign in,
 * and come back to `url` afterwards.
 */
export function requireUser(locals: App.Locals, url?: URL): SessionUser {
	if (!locals.user) {
		const next = url ? `?next=${encodeURIComponent(url.pathname + url.search)}` : '';
		redirect(303, `/${next}`);
	}
	return locals.user;
}

/** Guard for site-admin routes and actions. Call it in every load AND every action. */
export function requireAdmin(locals: App.Locals): SessionUser {
	const user = requireUser(locals);
	if (!user.isAdmin) error(403, 'Site admins only');
	return user;
}
