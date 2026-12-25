// G5API's CLIENTHOME: G5API redirects here after its Steam sign-in, with ?loginError= when it
// failed. Returns the member to where they were.
import { error, redirect } from '@sveltejs/kit';
import { signInOutcome, takeNext } from '#lib/server/g5api/connect.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url, cookies }) => {
	const next = takeNext(cookies, url);
	const outcome = signInOutcome(
		!!locals.user,
		locals.g5Unreachable,
		url.searchParams.get('loginError')
	);
	if (outcome === 'signed_in') redirect(303, next);
	// +error.svelte shows this one as "You're not on the list".
	if (outcome === 'not_listed') error(403, { message: 'not on the list' });
	return { outcome, next };
};
