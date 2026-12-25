import { error, redirect } from '@sveltejs/kit';
import type { SessionUser } from './session';

export type { SessionUser } from './session';

/**
 * Secure only when the request arrived over HTTPS (adapter-node derives the URL from ORIGIN).
 * SvelteKit's default marks cookies Secure on every host but localhost, so a plain-HTTP LAN
 * deployment (http://rng.lan) would have every cookie rejected by the browser.
 */
export function isSecure(url: URL): boolean {
	return url.protocol === 'https:';
}

/** Only same-site paths, so `next` can't be used as an open redirect. */
export function safeNext(next: string | null | undefined): string {
	// Browsers drop tabs and newlines from URLs, which would turn "/\t/host" into "//host".
	return next &&
		next.startsWith('/') &&
		!next.startsWith('//') &&
		!next.startsWith('/\\') &&
		!/[\t\r\n]/.test(next)
		? next
		: '/';
}

/**
 * Guard for member-only routes and actions. Anonymous visitors go to the home page to sign in,
 * and come back to `url` afterwards. While G5API is unreachable nobody can be identified, so the
 * answer is 503 rather than a sign-in.
 */
export function requireUser(locals: App.Locals, url?: URL): SessionUser {
	if (!locals.user) {
		if (locals.g5Unreachable) error(503, 'G5API is unreachable. Try again in a moment.');
		const next = url ? `?next=${encodeURIComponent(url.pathname + url.search)}` : '';
		redirect(303, `/${next}`);
	}
	return locals.user;
}

/** Guard for site-admin routes and actions. Call it in every load AND every action. */
export function requireAdmin(locals: App.Locals, url?: URL): SessionUser {
	const user = requireUser(locals, url);
	if (!user.isAdmin) error(403, 'Site admins only');
	return user;
}
