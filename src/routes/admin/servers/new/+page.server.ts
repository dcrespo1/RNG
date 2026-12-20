import { fail, redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import { connectionView, g5api, g5Connection } from '#lib/server/g5api/index.js';
import {
	formValues,
	registerForm,
	registerServer,
	ServerConflict
} from '#lib/server/servers/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, cookies }) => {
	const me = requireAdmin(locals);
	return { connection: connectionView(await g5Connection(cookies, me.steamId)) };
};

export const actions: Actions = {
	default: async ({ locals, request, cookies }) => {
		const me = requireAdmin(locals);
		const raw = Object.fromEntries(await request.formData());
		const values = formValues(raw);
		const parsed = registerForm.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { values, error: parsed.error.issues[0]?.message ?? 'Check the form.' });
		}
		const conn = await g5Connection(cookies, me.steamId);
		if (conn.status !== 'connected') {
			return fail(409, {
				values,
				error: 'Connect to G5API first: the server is registered as your own G5API account.'
			});
		}
		let result: Awaited<ReturnType<typeof registerServer>>;
		try {
			result = await registerServer(db, g5api(conn.session)!, parsed.data);
		} catch (e) {
			return fail(e instanceof ServerConflict ? 409 : 502, { values, error: (e as Error).message });
		}
		const q = new URLSearchParams();
		if (result.id !== null) q.set('registered', String(result.id));
		if (!result.reachable) q.set('unreachable', '1');
		redirect(303, `/admin/servers?${q}`);
	}
};
