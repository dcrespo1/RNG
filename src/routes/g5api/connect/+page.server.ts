// Starts G5API's Steam sign-in. A page route so errors render +error.svelte.
import { error, redirect } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/index.js';
import { g5LoginUrl } from '#lib/server/g5api/index.js';
import { rememberNext } from '#lib/server/g5api/connect.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url, cookies }) => {
	requireUser(locals, url);
	const login = g5LoginUrl();
	if (!login) error(503, 'G5API is not configured.');
	rememberNext(cookies, url.searchParams.get('next'), url.protocol === 'https:');
	redirect(303, login, { external: [new URL(login).origin] });
};
