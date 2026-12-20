import { redirect } from '@sveltejs/kit';
import { TEST_PLAYERS } from '$app/env/private';
import { z } from 'zod';
import { db } from '#lib/server/db/index.js';
import { requireUser } from '#lib/server/auth/index.js';
import { lobbyFail, lobbyFromParam } from '#lib/server/lobby/http.js';
import {
	addTestPlayers,
	cancelLobby,
	changeMaps,
	chooseFixedMaps,
	continueToMaps,
	draftPick,
	joinLobby,
	kickMember,
	leaveLobby,
	lockTeams,
	removeTestPlayers,
	renameTeam,
	resetToSetup,
	setCaptain,
	shuffleTeams,
	startDraft,
	startVeto,
	switchRole,
	updateFormat,
	updateSettings,
	vetoChoose,
	type Result
} from '#lib/server/lobby/service.js';
import { steamId64 } from '#lib/server/steam-id.js';
import { SPECTATOR_SLOTS, TEAM_NAME_MAX, TEAM_SIZE } from '#lib/lobby/types.js';
import { listMaps } from '#lib/server/maps/service.js';
import {
	connectionView,
	g5api,
	g5apiPublic,
	g5Connection,
	type G5Api,
	type G5Connection,
	type G5ConnectionView
} from '#lib/server/g5api/index.js';
import { lobbyServers } from '#lib/server/servers/service.js';
import { launchLobby, launchServers, type LaunchServer } from '#lib/server/lobby/launch.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url, cookies }) => {
	const me = requireUser(locals, url);
	const lobby = await lobbyFromParam(params.code);
	// Canonical URL: /lobby/ABC234 even if someone typed abc-234.
	if (params.code !== lobby.code) redirect(308, `/lobby/${lobby.code}`);
	const live = lobby.state !== 'launched' && lobby.state !== 'cancelled';
	// Only the lobby admin's launch screen acts as a G5API account (their own); the server panel
	// asks G5API anonymously, so other members never need to connect.
	const launching = lobby.state === 'ready' && lobby.adminSteamId === me.steamId;
	const conn = launching ? await g5Connection(cookies, me.steamId) : null;
	const api = conn?.status === 'connected' ? g5api(conn.session) : null;
	return {
		lobby,
		me: me.steamId,
		testPlayers: TEST_PLAYERS,
		mapPool: await listMaps(db),
		servers: live ? await serverPanel() : null,
		launch: await launchInfo(lobby, me.steamId, conn, api)
	};
};

/**
 * Which game servers this lobby could launch on: the ones site admins enabled, and whether each
 * is free right now (from G5API's public match list, no G5API sign-in needed).
 */
async function serverPanel() {
	try {
		return { list: await lobbyServers(db, g5apiPublic()), error: null as string | null };
	} catch (e) {
		return { list: await lobbyServers(db, null), error: (e as Error).message };
	}
}

/**
 * The lobby admin's launch screen: their G5API connection (launching runs as their own G5API
 * account) and which servers can take the match right now.
 */
async function launchInfo(
	lobby: { state: string; adminSteamId: string },
	me: string,
	conn: G5Connection | null,
	api: G5Api | null
) {
	const none = {
		connection: null as G5ConnectionView | null,
		servers: [] as LaunchServer[],
		error: null as string | null
	};
	if (lobby.state !== 'ready' || lobby.adminSteamId !== me || !conn) return none;
	const connection = connectionView(conn);
	if (!api) return { ...none, connection };
	try {
		return { ...none, connection, servers: await launchServers(db, api) };
	} catch (e) {
		return { ...none, connection, error: (e as Error).message };
	}
}

const role = z.enum(['player', 'spectator']);
const settings = z.object({
	version: z.coerce.number().int(),
	teamSize: z.coerce.number().int().min(TEAM_SIZE.min).max(TEAM_SIZE.max),
	spectatorSlots: z.coerce.number().int().min(SPECTATOR_SLOTS.min).max(SPECTATOR_SLOTS.max),
	teamMode: z.enum(['random', 'draft']),
	pickOrder: z.enum(['alternate', 'snake'])
});
const captain = z.object({ steamId: steamId64, on: z.enum(['true', 'false']) });
const rename = z.object({
	team: z.enum(['1', '2']).transform((t) => (t === '1' ? 1 : 2)),
	name: z.string().trim().min(1).max(TEAM_NAME_MAX)
});

const vetoChoice = z.union([
	z.object({
		step: z.coerce.number().int().min(0).max(50),
		mapId: z.coerce.number().int().positive()
	}),
	z.object({ step: z.coerce.number().int().min(0).max(50), side: z.enum(['ct', 't']) })
]);

const format = z.object({
	series: z.enum(['bo1', 'bo3']),
	mapMode: z.enum(['fixed', 'veto']),
	wingman: z
		.literal('on')
		.optional()
		.transform((v) => v === 'on')
});

/** Every action: signed-in user + the lobby from the URL. Authorization is in the service. */
async function context(locals: App.Locals, url: URL, code: string) {
	const me = requireUser(locals, url);
	const lobby = await lobbyFromParam(code);
	return { me: me.steamId, lobbyId: lobby.id };
}
const form = async (request: Request) => Object.fromEntries(await request.formData());

const done = (res: Result) => (res.ok ? { ok: true } : lobbyFail(res.error));

export const actions: Actions = {
	join: async ({ locals, params, request, url }) => {
		const me = requireUser(locals, url);
		const lobby = await lobbyFromParam(params.code);
		const preferred = role.safeParse((await request.formData()).get('role'));
		return done(await joinLobby(db, lobby.id, me.steamId, preferred.data));
	},
	leave: async ({ locals, params, url }) => {
		const me = requireUser(locals, url);
		const lobby = await lobbyFromParam(params.code);
		const res = await leaveLobby(db, lobby.id, me.steamId);
		if (!res.ok) return lobbyFail(res.error);
		redirect(303, '/');
	},
	role: async ({ locals, params, request, url }) => {
		const me = requireUser(locals, url);
		const lobby = await lobbyFromParam(params.code);
		const parsed = role.safeParse((await request.formData()).get('role'));
		if (!parsed.success) return lobbyFail('bad_settings');
		return done(await switchRole(db, lobby.id, me.steamId, parsed.data));
	},
	kick: async ({ locals, params, request, url }) => {
		const me = requireUser(locals, url);
		const lobby = await lobbyFromParam(params.code);
		const target = steamId64.safeParse((await request.formData()).get('steamId'));
		if (!target.success) return lobbyFail('not_member');
		return done(await kickMember(db, lobby.id, me.steamId, target.data));
	},
	cancel: async ({ locals, params, url }) => {
		const me = requireUser(locals, url);
		const lobby = await lobbyFromParam(params.code);
		return done(await cancelLobby(db, lobby.id, me.steamId));
	},
	settings: async ({ locals, params, request, url }) => {
		const me = requireUser(locals, url);
		const lobby = await lobbyFromParam(params.code);
		const parsed = settings.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return lobbyFail('bad_settings');
		const { version, ...next } = parsed.data;
		return done(await updateSettings(db, lobby.id, me.steamId, version, next));
	},
	shuffle: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await shuffleTeams(db, lobbyId, me));
	},
	lock: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await lockTeams(db, lobbyId, me));
	},
	captain: async ({ locals, params, request, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		const parsed = captain.safeParse(await form(request));
		if (!parsed.success) return lobbyFail('not_member');
		return done(await setCaptain(db, lobbyId, me, parsed.data.steamId, parsed.data.on === 'true'));
	},
	startDraft: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await startDraft(db, lobbyId, me));
	},
	pick: async ({ locals, params, request, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		const target = steamId64.safeParse((await request.formData()).get('steamId'));
		if (!target.success) return lobbyFail('not_in_pool');
		return done(await draftPick(db, lobbyId, me, target.data));
	},
	reset: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await resetToSetup(db, lobbyId, me));
	},
	format: async ({ locals, params, request, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		const parsed = format.safeParse(await form(request));
		if (!parsed.success) return lobbyFail('bad_settings');
		return done(await updateFormat(db, lobbyId, me, parsed.data));
	},
	toMaps: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await continueToMaps(db, lobbyId, me));
	},
	fixedMaps: async ({ locals, params, request, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		const ids = z
			.array(z.coerce.number().int().positive())
			.max(5)
			.safeParse((await request.formData()).getAll('map'));
		if (!ids.success) return lobbyFail('wrong_map_count');
		return done(await chooseFixedMaps(db, lobbyId, me, ids.data));
	},
	startVeto: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await startVeto(db, lobbyId, me));
	},
	veto: async ({ locals, params, request, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		const parsed = vetoChoice.safeParse(await form(request));
		if (!parsed.success) return lobbyFail('bad_choice');
		const { step, ...choice } = parsed.data;
		return done(await vetoChoose(db, lobbyId, me, step, choice));
	},
	launch: async ({ locals, params, request, url, cookies }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		const serverId = z.coerce
			.number()
			.int()
			.min(0)
			.safeParse((await request.formData()).get('serverId'));
		if (!serverId.success) return lobbyFail('server_unavailable');
		// Launching acts as the lobby admin's own G5API account (their forwarded session).
		const conn = await g5Connection(cookies, me);
		if (conn.status === 'unconfigured') return lobbyFail('g5_not_configured');
		if (conn.status !== 'connected') return lobbyFail('g5_not_connected');
		const res = await launchLobby(
			db,
			(onCall) => g5api(conn.session, { onCall }),
			lobbyId,
			me,
			serverId.data
		);
		return res.ok ? { ok: true } : lobbyFail(res.error, { error: res.message });
	},
	changeMaps: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await changeMaps(db, lobbyId, me));
	},
	addTestPlayers: async ({ locals, params, url }) => {
		if (!TEST_PLAYERS) return lobbyFail('test_players_off');
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await addTestPlayers(db, lobbyId, me));
	},
	removeTestPlayers: async ({ locals, params, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		return done(await removeTestPlayers(db, lobbyId, me));
	},
	rename: async ({ locals, params, request, url }) => {
		const { me, lobbyId } = await context(locals, url, params.code);
		const parsed = rename.safeParse(await form(request));
		if (!parsed.success) return lobbyFail('bad_name');
		return done(await renameTeam(db, lobbyId, me, parsed.data.team, parsed.data.name));
	}
};
