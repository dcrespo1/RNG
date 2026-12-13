import { fail, redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.js';
import { requireUser } from '#lib/server/auth/index.js';
import { normalizeCode } from '#lib/server/lobby/codes.js';
import { lobbyFail } from '#lib/server/lobby/http.js';
import {
	createLobby,
	findActiveLobbyFor,
	getLobbyByCode,
	joinLobby
} from '#lib/server/lobby/service.js';
import { safeNext } from '#lib/server/auth/index.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => ({
	activeLobby: locals.user ? await findActiveLobbyFor(db, locals.user.steamId) : null,
	next: safeNext(url.searchParams.get('next'))
});

export const actions: Actions = {
	create: async ({ locals }) => {
		const me = requireUser(locals);
		const res = await createLobby(db, me.steamId);
		if (!res.ok) return lobbyFail(res.error);
		redirect(303, `/lobby/${res.code}`);
	},
	join: async ({ locals, request }) => {
		const me = requireUser(locals);
		const value = (await request.formData()).get('code');
		const raw = typeof value === 'string' ? value : '';
		const code = normalizeCode(raw);
		if (!code) return fail(400, { error: 'Lobby codes are 6 letters and digits.', code: raw });
		const lobby = await getLobbyByCode(db, code);
		if (!lobby) return lobbyFail('not_found', { code: raw });
		const res = await joinLobby(db, lobby.id, me.steamId);
		if (!res.ok) return lobbyFail(res.error, { code: raw });
		redirect(303, `/lobby/${code}`);
	}
};
