// Starts signing in: G5API's Steam sign-in. A page route so errors render +error.svelte.
import { redirect } from '@sveltejs/kit';
import { safeNext } from '#lib/server/auth/index.js';
import { g5LoginUrl } from '#lib/server/g5api/index.js';
import { rememberNext } from '#lib/server/g5api/connect.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url, cookies }) => {
	const next = url.searchParams.get('next');
	if (locals.user) redirect(303, safeNext(next));
	const login = g5LoginUrl();
	rememberNext(cookies, next, url);
	redirect(303, login, { external: [new URL(login).origin] });
};
