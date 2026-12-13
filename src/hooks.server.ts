import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { ADMIN_STEAM_IDS, MAP_IMAGE_IMPORT } from '$app/env/private';
import { db } from '#lib/server/db/index.js';
import { seedAdminsIfEmpty } from '#lib/server/auth/allowlist.js';
import { importMapImages, seedMapsIfEmpty } from '#lib/server/maps/service.js';
import { SESSION_COOKIE, validateSession } from '#lib/server/auth/sessions.js';
import { clearSessionCookie, setSessionCookie } from '#lib/server/auth/index.js';

export const init: ServerInit = async () => {
	const seeded = await seedAdminsIfEmpty(db, ADMIN_STEAM_IDS);
	if (seeded) console.log(`allow-list was empty: seeded ${seeded} admin(s) from ADMIN_STEAM_IDS`);
	const mapsSeeded = await seedMapsIfEmpty(db);
	if (mapsSeeded) console.log(`map pool was empty: seeded ${mapsSeeded} maps`);
	if (MAP_IMAGE_IMPORT) {
		// In the background: startup must not wait on GitHub, or fail when it's unreachable.
		importMapImages(db, { mode: 'missing' })
			.then((r) => {
				if (r.imported.length) console.log(`map images imported: ${r.imported.join(', ')}`);
				if (r.notFound.length) console.log(`no cs2-map-icons images for: ${r.notFound.join(', ')}`);
				for (const f of r.failed) console.warn(`map image import failed for ${f.name}: ${f.error}`);
			})
			.catch((e: Error) => console.warn(`map image import skipped: ${e.message}`));
	}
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
