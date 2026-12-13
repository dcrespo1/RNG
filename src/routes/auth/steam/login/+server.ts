import { redirect } from '@sveltejs/kit';
import { buildLoginUrl } from '#lib/server/auth/openid.js';
import { safeNext } from '#lib/server/auth/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const next = safeNext(url.searchParams.get('next'));
	const callback =
		next === '/' ? '/auth/steam/callback' : `/auth/steam/callback?next=${encodeURIComponent(next)}`;
	redirect(303, buildLoginUrl(url.origin, callback), {
		external: ['https://steamcommunity.com']
	});
};
