import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { ADMIN_STEAM_IDS, MAP_IMAGE_IMPORT } from '$app/env/private';
import { db } from '#lib/server/db/index.js';
import { seedAdminsIfEmpty } from '#lib/server/auth/allowlist.js';
import { importMapImages, seedMapsIfEmpty } from '#lib/server/maps/service.js';
import { SESSION_COOKIE, validateSession } from '#lib/server/auth/sessions.js';
import { sweepVetoTimers } from '#lib/server/lobby/service.js';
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
	startVetoTimer();
};

/**
 * Veto steps end on a timer: every 250 ms, resolve the steps that are due (votes counted, or a
 * random choice). The deadline lives in Postgres, so a restart picks up where it left off, and
 * the row lock makes it safe with more than one app instance.
 */
function startVetoTimer() {
	let running = false;
	setInterval(() => {
		if (running) return;
		running = true;
		sweepVetoTimers(db)
			.catch((e: Error) => console.warn(`veto timer sweep failed: ${e.message}`))
			.finally(() => (running = false));
	}, 250).unref();
}

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.user = null;
	const token = event.cookies.get(SESSION_COOKIE);
	if (token) {
		const result = await validateSession(db, token);
		if (result) {
			event.locals.user = result.user;
			if (result.renewedUntil)
				setSessionCookie(event.cookies, event.url, token, result.renewedUntil);
		} else {
			clearSessionCookie(event.cookies, event.url);
		}
	}
	return resolve(event);
};
