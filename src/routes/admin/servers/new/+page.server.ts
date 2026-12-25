import { fail, redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import { memberG5api } from '#lib/server/g5api/index.js';
import {
	formValues,
	registerForm,
	registerServer,
	ServerConflict
} from '#lib/server/servers/service.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	requireAdmin(locals, url);
};

export const actions: Actions = {
	default: async ({ locals, request }) => {
		requireAdmin(locals);
		const raw = Object.fromEntries(await request.formData());
		const values = formValues(raw);
		const parsed = registerForm.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { values, error: parsed.error.issues[0]?.message ?? 'Check the form.' });
		}
		let result: Awaited<ReturnType<typeof registerServer>>;
		try {
			result = await registerServer(db, memberG5api(locals), parsed.data);
		} catch (e) {
			return fail(e instanceof ServerConflict ? 409 : 502, { values, error: (e as Error).message });
		}
		const q = new URLSearchParams();
		if (result.id !== null) q.set('registered', String(result.id));
		if (!result.reachable) q.set('unreachable', '1');
		redirect(303, `/admin/servers?${q}`);
	}
};
