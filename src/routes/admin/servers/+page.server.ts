import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import { g5api } from '#lib/server/g5api/index.js';
import { adminServers, setServerEnabled, type AdminServer } from '#lib/server/lobby/launch.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const api = g5api();
	if (!api) return { configured: false, servers: [] as AdminServer[], error: null };
	try {
		return { configured: true, servers: await adminServers(db, api), error: null };
	} catch (e) {
		return { configured: true, servers: [] as AdminServer[], error: (e as Error).message };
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
