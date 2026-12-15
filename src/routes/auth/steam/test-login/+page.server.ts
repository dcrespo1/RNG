// A page route (not +server.ts) so error() renders +error.svelte.
// Test-only Steam stub: signs in as any SteamID64 without Steam, for Playwright.
// It still goes through the allow-list and real sessions. It answers 404 unless NODE_ENV=test.
import { error, redirect } from '@sveltejs/kit';
import { NODE_ENV } from '$app/env/private';
import { db } from '#lib/server/db/index.js';
import { completeLogin } from '#lib/server/auth/login.js';
import { safeNext, setSessionCookie } from '#lib/server/auth/index.js';
import { steamId64 } from '#lib/server/steam-id.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, cookies }) => {
	if (NODE_ENV !== 'test') error(404, 'Not found');

	const steamId = steamId64.safeParse(url.searchParams.get('steamid'));
	if (!steamId.success) error(400, 'steamid must be a SteamID64');
	const name = url.searchParams.get('name') || `Player ${steamId.data.slice(-4)}`;

	const session = await completeLogin(db, steamId.data, { personaName: name, avatarUrl: null });
	if (!session) error(403, { message: 'not on the list' });

	setSessionCookie(cookies, url, session.token, session.expiresAt);
	redirect(303, safeNext(url.searchParams.get('next')));
};
