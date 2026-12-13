// Glue between the lobby service and SvelteKit routes: code lookup and error mapping.
import { error, fail } from '@sveltejs/kit';
import { db } from '../db/index';
import { normalizeCode } from './codes';
import { lobbyErrorMessages, type LobbyError } from './rules';
import { getLobbyByCode } from './service';

const status: Partial<Record<LobbyError, number>> = {
	not_found: 404,
	not_lobby_admin: 403,
	stale: 409,
	full: 409,
	role_full: 409,
	in_other_lobby: 409
};

/** Loads the lobby for a route param, or renders the 404 page. */
export async function lobbyFromParam(param: string) {
	const code = normalizeCode(param);
	const lobby = code ? await getLobbyByCode(db, code) : null;
	if (!lobby) error(404, `No lobby with code ${param.toUpperCase()}`);
	return lobby;
}

export function lobbyFail(e: LobbyError, extra: Record<string, unknown> = {}) {
	return fail(status[e] ?? 400, { error: lobbyErrorMessages[e], ...extra });
}
