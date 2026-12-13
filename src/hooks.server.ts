import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { ADMIN_STEAM_IDS } from '$app/env/private';
import { db } from '#lib/server/db/index.js';
import { seedAdminsIfEmpty } from '#lib/server/auth/allowlist.js';
import { SESSION_COOKIE, validateSession } from '#lib/server/auth/sessions.js';
import { clearSessionCookie, setSessionCookie } from '#lib/server/auth/index.js';

export const init: ServerInit = async () => {
	const seeded = await seedAdminsIfEmpty(db, ADMIN_STEAM_IDS);
	if (seeded) console.log(`allow-list was empty: seeded ${seeded} admin(s) from ADMIN_STEAM_IDS`);
};

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.user = null;
	const token = event.cookies.get(SESSION_COOKIE);
	if (token) {
		const result = await validateSession(db, token);
		if (result) {
			event.locals.user = result.user;
			if (result.renewedUntil) setSessionCookie(event.cookies, token, result.renewedUntil);
		} else {
			clearSessionCookie(event.cookies);
		}
	}
	return resolve(event);
};
