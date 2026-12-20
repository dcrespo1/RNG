import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import { connectionView, g5api, g5Connection } from '#lib/server/g5api/index.js';
import {
	deleteServer,
	editableServer,
	formValues,
	ServerConflict,
	updateForm,
	updateServer,
	type EditableServer
} from '#lib/server/servers/service.js';
import type { Actions, PageServerLoad } from './$types';

const serverId = (raw: string) => {
	const id = z.coerce.number().int().nonnegative().safeParse(raw);
	if (!id.success) error(404, 'No such server.');
	return id.data;
};

export const load: PageServerLoad = async ({ locals, cookies, params }) => {
	const me = requireAdmin(locals);
	const id = serverId(params.id);
	const conn = await g5Connection(cookies, me.steamId);
	const none = {
		id,
		connection: connectionView(conn),
		server: null as EditableServer | null,
		error: null as string | null
	};
	if (conn.status !== 'connected') return none;
	let server: Awaited<ReturnType<typeof editableServer>>;
	try {
		server = await editableServer(g5api(conn.session)!, conn.g5User, id);
	} catch (e) {
		return { ...none, error: (e as Error).message };
	}
	if (server === 'not_found') error(404, 'G5API has no server with that id your account can see.');
	if (server === 'forbidden') {
		error(
			403,
			'Only the G5API account that registered this server (or a G5API super admin) can edit it.'
		);
	}
	return { ...none, server };
};

export const actions: Actions = {
	save: async ({ locals, request, cookies, params }) => {
		const me = requireAdmin(locals);
		const id = serverId(params.id);
		const raw = Object.fromEntries(await request.formData());
		const values = formValues(raw);
		const parsed = updateForm.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { values, error: parsed.error.issues[0]?.message ?? 'Check the form.' });
		}
		const conn = await g5Connection(cookies, me.steamId);
		if (conn.status !== 'connected') return fail(409, { values, error: 'Connect to G5API first.' });
		try {
			await updateServer(db, g5api(conn.session)!, id, parsed.data);
		} catch (e) {
			return fail(e instanceof ServerConflict ? 409 : 502, { values, error: (e as Error).message });
		}
		redirect(303, '/admin/servers');
	},

	delete: async ({ locals, cookies, params }) => {
		const me = requireAdmin(locals);
		const id = serverId(params.id);
		const conn = await g5Connection(cookies, me.steamId);
		if (conn.status !== 'connected') return fail(409, { error: 'Connect to G5API first.' });
		try {
			await deleteServer(db, g5api(conn.session)!, id);
		} catch (e) {
			return fail(502, { error: (e as Error).message });
		}
		redirect(303, '/admin/servers');
	}
};
