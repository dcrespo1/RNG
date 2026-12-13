import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.js';
import { lobbyEventStream } from '#lib/server/events/index.js';
import { normalizeCode } from '#lib/server/lobby/codes.js';
import { getLobbyByCode, getLobbyById } from '#lib/server/lobby/service.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) error(401, 'Sign in first');
	const code = normalizeCode(params.code);
	const lobby = code ? await getLobbyByCode(db, code) : null;
	if (!lobby) error(404, 'No such lobby');
	return lobbyEventStream(lobby.id, () => getLobbyById(db, lobby.id));
};
