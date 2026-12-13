import { redirect } from '@sveltejs/kit';
import { buildLoginUrl } from '#lib/server/auth/openid.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	redirect(303, buildLoginUrl(url.origin, '/auth/steam/callback'), {
		external: ['https://steamcommunity.com']
	});
};
