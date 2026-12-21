import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import { connectionView, g5api, g5Connection } from '#lib/server/g5api/index.js';
import {
	adminServers,
	freeServer,
	removeServer,
	ServerConflict,
	setServerEnabled,
	unhideServer,
	type AdminServer
} from '#lib/server/servers/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies, url }) => {
	const me = requireAdmin(locals);
	// Listed as the site admin's own G5API account (their forwarded session).
	const conn = await g5Connection(cookies, me.steamId);
	const none = {
		connection: connectionView(conn),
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
	if (conn.status !== 'connected') return none;
	try {
		return { ...none, servers: await adminServers(db, g5api(conn.session)!, conn.g5User) };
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
	check: async ({ locals, request, cookies }) => {
		const me = requireAdmin(locals);
		const parsed = serverId.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		const conn = await g5Connection(cookies, me.steamId);
		if (conn.status !== 'connected') return fail(409, { error: 'Connect to G5API first.' });
		try {
			const status = await g5api(conn.session)!.serverStatus(parsed.data.id);
			return { checked: { id: parsed.data.id, ...status } };
		} catch (e) {
			return fail(502, { error: (e as Error).message });
		}
	},

	/**
	 * Removes a server from the list: deleted in G5API when this account may manage it, otherwise
	 * only forgotten by RNG.
	 */
	remove: async ({ locals, request, cookies }) => {
		const me = requireAdmin(locals);
		const parsed = serverId.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		const conn = await g5Connection(cookies, me.steamId);
		if (conn.status !== 'connected') return fail(409, { error: 'Connect to G5API first.' });
		try {
			const how = await removeServer(db, g5api(conn.session)!, conn.g5User, parsed.data.id);
			return { removed: { id: parsed.data.id, how } };
		} catch (e) {
			return fail(e instanceof ServerConflict ? 409 : 502, { error: (e as Error).message });
		}
	},

	/** Puts a hidden server back on the list. */
	unhide: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = serverId.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		await unhideServer(db, parsed.data.id);
		return { ok: true };
	},

	/** Frees a server G5API still marks as in use, by cancelling the open match on it. */
	free: async ({ locals, request, cookies }) => {
		const me = requireAdmin(locals);
		const parsed = serverId.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Invalid server.' });
		const conn = await g5Connection(cookies, me.steamId);
		if (conn.status !== 'connected') return fail(409, { error: 'Connect to G5API first.' });
		try {
			const cancelled = await freeServer(g5api(conn.session)!, parsed.data.id);
			return { freed: { id: parsed.data.id, matches: cancelled } };
		} catch (e) {
			return fail(e instanceof ServerConflict ? 409 : 502, { error: (e as Error).message });
		}
	}
};
