import { error, redirect, type Cookies } from '@sveltejs/kit';
import { SESSION_COOKIE, SESSION_TTL_MS, type SessionUser } from './sessions';

export { SESSION_COOKIE, type SessionUser } from './sessions';

export function setSessionCookie(cookies: Cookies, token: string, expiresAt: Date) {
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		expires: expiresAt,
		maxAge: Math.floor(SESSION_TTL_MS / 1000)
	});
}

export function clearSessionCookie(cookies: Cookies) {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

/** Guard for member-only routes and actions. Anonymous visitors go to the home page to sign in. */
export function requireUser(locals: App.Locals): SessionUser {
	if (!locals.user) redirect(303, '/');
	return locals.user;
}

/** Guard for site-admin routes and actions. Call it in every load AND every action. */
export function requireAdmin(locals: App.Locals): SessionUser {
	const user = requireUser(locals);
	if (!user.isAdmin) error(403, 'Site admins only');
	return user;
}
