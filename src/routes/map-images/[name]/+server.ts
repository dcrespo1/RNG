import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.js';
import { getMapImage } from '#lib/server/maps/service.js';
import type { RequestHandler } from './$types';

/** Map screenshots. URLs carry ?v=<imageVersion>, so a matching request can be cached forever. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!locals.user) error(401, 'Sign in first');
	const img = await getMapImage(db, params.name);
	if (!img) error(404, 'No screenshot for that map');
	const pinned = url.searchParams.get('v') === String(img.version);
	return new Response(new Uint8Array(img.bytes), {
		headers: {
			'content-type': img.type,
			'cache-control': pinned ? 'private, max-age=31536000, immutable' : 'private, no-cache',
			'x-content-type-options': 'nosniff'
		}
	});
};
