// A page route (not +server.ts) so error() renders +error.svelte, e.g. the "not on the list" page.
import { error, redirect } from '@sveltejs/kit';
import { STEAM_API_KEY } from '$app/env/private';
import { db } from '#lib/server/db/index.js';
import { verifyAssertion } from '#lib/server/auth/openid.js';
import { getPlayerSummary } from '#lib/server/auth/steam-api.js';
import { completeLogin } from '#lib/server/auth/login.js';
import { safeNext, setSessionCookie } from '#lib/server/auth/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, cookies, fetch }) => {
	const result = await verifyAssertion({ callbackUrl: url, fetch });
	if (!result.ok) {
		if (result.reason === 'cancelled') redirect(303, '/');
		console.warn(`Steam sign-in rejected: ${result.reason}`);
		error(401, 'Steam sign-in could not be verified. Please try again.');
	}

	const profile = await getPlayerSummary(result.steamId, STEAM_API_KEY, fetch);
	const session = await completeLogin(db, result.steamId, profile);
	if (!session) error(403, { message: 'not on the list' });

	setSessionCookie(cookies, url, session.token, session.expiresAt);
	redirect(303, safeNext(url.searchParams.get('next')));
};
