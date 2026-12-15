import { redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.js';
import { deleteSession, SESSION_COOKIE } from '#lib/server/auth/sessions.js';
import { clearSessionCookie } from '#lib/server/auth/index.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies, url }) => {
	const token = cookies.get(SESSION_COOKIE);
	if (token) await deleteSession(db, token);
	clearSessionCookie(cookies, url);
	redirect(303, '/');
};
