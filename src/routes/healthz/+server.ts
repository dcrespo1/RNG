import { json } from '@sveltejs/kit';
import { pingDb } from '#lib/server/db/index.js';
import { checkHealth } from '#lib/server/health/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	const { httpStatus, body } = await checkHealth(pingDb);
	return json(body, { status: httpStatus, headers: { 'cache-control': 'no-store' } });
};
