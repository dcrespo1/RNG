import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import { connectionView, g5api, g5Connection } from '#lib/server/g5api/index.js';
import { adminServers, setServerEnabled, type AdminServer } from '#lib/server/lobby/launch.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies }) => {
	const me = requireAdmin(locals);
	// Listed as the site admin's own G5API account (their forwarded session).
	const conn = await g5Connection(cookies, me.steamId);
	const none = { connection: connectionView(conn), servers: [] as AdminServer[], error: null };
	if (conn.status !== 'connected') return none;
	try {
		return { ...none, servers: await adminServers(db, g5api(conn.session)!) };
	} catch (e) {
		return { ...none, error: (e as Error).message };
	}
};

const toggle = z.object({
	id: z.coerce.number().int().min(0),
	name: z.string().trim().min(1).max(200),
	enabled: z.enum(['true', 'false']).transform((v) => v === 'true')
});

export const actions: Actions = {
	toggle: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = toggle.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		await setServerEnabled(db, parsed.data, parsed.data.enabled);
		return { ok: true };
	}
};
