import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import { memberG5api } from '#lib/server/g5api/index.js';
import {
	adminServers,
	freeServer,
	removeServer,
	ServerConflict,
	setServerEnabled,
	type AdminServer
} from '#lib/server/servers/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const me = requireAdmin(locals, url);
	const none = {
		servers: [] as AdminServer[],
		error: null as string | null,
		// Set by /admin/servers/new after registering, so the list can point at the new server.
		registered: z.coerce
			.number()
			.int()
			.nonnegative()
			.safeParse(url.searchParams.get('registered') ?? undefined).data,
		unreachable: url.searchParams.get('unreachable') === '1'
	};
	try {
		// Listed as the site admin's own G5API account (their forwarded session).
		return { ...none, servers: await adminServers(db, memberG5api(locals), me) };
	} catch (e) {
		return { ...none, error: (e as Error).message };
	}
};

const toggle = z.object({
	id: z.coerce.number().int().min(0),
	name: z.string().trim().min(1).max(200),
	enabled: z.enum(['true', 'false']).transform((v) => v === 'true')
});
const serverId = z.object({ id: z.coerce.number().int().nonnegative() });

export const actions: Actions = {
	toggle: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = toggle.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		await setServerEnabled(db, parsed.data, parsed.data.enabled);
		return { ok: true };
	},

	/** Ping the server over RCON through G5API (owner or G5API super admin). */
	check: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = serverId.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		try {
			const status = await memberG5api(locals).serverStatus(parsed.data.id);
			return { checked: { id: parsed.data.id, ...status } };
		} catch (e) {
			return fail(502, { error: (e as Error).message });
		}
	},

	/**
	 * Deletes a server this account owns (or any, as a G5API super admin) from G5API and RNG; a
	 * server G5API no longer has is only forgotten by RNG. Anyone else's server is refused.
	 */
	remove: async ({ locals, request }) => {
		const me = requireAdmin(locals);
		const parsed = serverId.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		try {
			const how = await removeServer(db, memberG5api(locals), me, parsed.data.id);
			return { removed: { id: parsed.data.id, how } };
		} catch (e) {
			return fail(e instanceof ServerConflict ? 409 : 502, { error: (e as Error).message });
		}
	},

	/** Frees a server G5API still marks as in use, by cancelling the open match on it. */
	free: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = serverId.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		try {
			const cancelled = await freeServer(memberG5api(locals), parsed.data.id);
			return { freed: { id: parsed.data.id, matches: cancelled } };
		} catch (e) {
			return fail(e instanceof ServerConflict ? 409 : 502, { error: (e as Error).message });
		}
	}
};
