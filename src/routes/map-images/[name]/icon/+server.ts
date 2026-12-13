import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.js';
import { getMapIcon } from '#lib/server/maps/service.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, url }) => {
	if (!locals.user) error(401, 'Sign in first');
	const icon = await getMapIcon(db, params.name);
	if (!icon) error(404, 'No emblem for that map');
	const pinned = url.searchParams.get('v') === String(icon.version);
	return new Response(new Uint8Array(icon.bytes), {
		headers: {
			'content-type': icon.type,
			'cache-control': pinned ? 'private, max-age=31536000, immutable' : 'private, no-cache',
			'x-content-type-options': 'nosniff'
		}
	});
};
