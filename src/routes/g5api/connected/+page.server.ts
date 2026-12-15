// G5API's CLIENTHOME: G5API redirects here after its Steam sign-in. Checks the new G5API session
// belongs to the same Steam account as the RNG member, then returns them where they were.
import { redirect } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/index.js';
import { g5Connection, g5LogoutUrl } from '#lib/server/g5api/index.js';
import { takeNext } from '#lib/server/g5api/connect.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, cookies }) => {
	const me = requireUser(locals, url);
	const next = takeNext(cookies, url);
	const conn = await g5Connection(cookies, me.steamId);
	if (conn.status === 'connected') redirect(303, next);
	return {
		status: conn.status,
		next,
		g5Name: conn.status === 'mismatch' ? (conn.g5User.name ?? conn.g5User.steam_id) : null,
		message: conn.status === 'unreachable' ? conn.message : null,
		logoutUrl: g5LogoutUrl()
	};
};
