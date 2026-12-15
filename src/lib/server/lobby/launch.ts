// Launch: create both teams and the match in G5API, then mark the lobby launched.
// Retries are safe: team and match ids are stored the moment G5API returns them, and reused.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { g5apiCalls, gameServers, lobbies, lobbyTeams } from '../db/schema';
import { G5ApiError, type G5Api, type G5Call } from '../g5api/client';
import type { TeamNo } from '../../lobby/types';
import { checkLaunchable, matchPayload, teamPayload } from './launch-payload';
import { lobbyErrorMessages, type LobbyError } from './rules';
import { getLobbyById, launchClaimed, mutate } from './service';

export type LaunchResult =
	{ ok: true; matchId: number } | { ok: false; error: LobbyError; message: string };

/** Builds a G5API client whose calls are written to g5api_calls for this lobby. */
export type ApiFactory = (onCall: (call: G5Call) => Promise<void>) => G5Api | null;

const failed = (error: LobbyError, message = lobbyErrorMessages[error]) =>
	({ ok: false, error, message }) as const;

/** Raised inside a launch: the lobby changed (reset, change maps) while G5API calls ran. */
class ClaimLost extends Error {}

export async function launchLobby(
	db: Db,
	makeApi: ApiFactory,
	lobbyId: string,
	actor: string,
	serverId: number,
	{ now = new Date() }: { now?: Date } = {}
): Promise<LaunchResult> {
	const onCall = async (c: G5Call) => {
		await db
			.insert(g5apiCalls)
			.values({ lobbyId, ...c })
			.catch((e: Error) => console.warn(`g5api_calls insert failed: ${e.message}`));
	};
	const api = makeApi(onCall);
	if (!api) return failed('g5_not_configured');

	// 1. Claim the launch (everyone sees "Launching…"). The claim time doubles as a fencing token.
	let resumeMatch = null as number | null;
	const claim = await mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.adminSteamId !== actor) return { ok: false, error: 'not_lobby_admin' };
		if (lobby.state !== 'ready') return { ok: false, error: 'bad_transition' };
		if (launchClaimed(lobby, now)) return { ok: false, error: 'launching' };
		resumeMatch = lobby.g5MatchId;
		// A match from an earlier attempt pins its server; otherwise the server must be enabled.
		if (!resumeMatch) {
			const [srv] = await tx
				.select({ enabled: gameServers.enabled })
				.from(gameServers)
				.where(eq(gameServers.g5ServerId, serverId));
			if (!srv?.enabled) return { ok: false, error: 'server_not_enabled' };
		}
		return {
			ok: true,
			patch: {
				launchStartedAt: now,
				launchError: null,
				...(resumeMatch ? {} : { serverId })
			}
		};
	});
	if (!claim.ok) return failed(claim.error);

	const stillOurs = and(eq(lobbies.id, lobbyId), eq(lobbies.launchStartedAt, now));
	/** Writes a launch result only while our claim stands. */
	async function record(patch: Partial<typeof lobbies.$inferInsert>) {
		const rows = await db.update(lobbies).set(patch).where(stillOurs).returning({ id: lobbies.id });
		if (!rows.length) throw new ClaimLost();
	}

	try {
		const lobby = await getLobbyById(db, lobbyId);
		if (!lobby) throw new ClaimLost();
		const problem = checkLaunchable(lobby);
		if (problem) {
			const error: LobbyError = problem === 'not_ready' ? 'bad_transition' : problem;
			return await release(lobbyErrorMessages[error], error);
		}

		let matchId = resumeMatch;
		if (!matchId) {
			// 2. The server must be free right now (G5API's own view).
			const available = await api.listAvailableServers();
			const server = available.find((s) => s.id === serverId);
			if (!server)
				return await release(lobbyErrorMessages.server_unavailable, 'server_unavailable');
			await record({
				serverName: server.display_name ?? `Server ${serverId}`,
				serverAddress: server.ip_string && server.port ? `${server.ip_string}:${server.port}` : null
			});

			// 3. Teams: create once, then reuse (and refresh name/roster) on retries.
			const teamIds = {} as Record<TeamNo, number>;
			const existing = await db
				.select({ team: lobbyTeams.team, g5TeamId: lobbyTeams.g5TeamId })
				.from(lobbyTeams)
				.where(eq(lobbyTeams.lobbyId, lobbyId));
			for (const team of [1, 2] as const) {
				const payload = teamPayload(lobby, team);
				const known = existing.find((r) => r.team === team)?.g5TeamId;
				if (known) {
					await api.updateTeam(known, payload);
					teamIds[team] = known;
				} else {
					teamIds[team] = await api.createTeam(payload);
					await db
						.update(lobbyTeams)
						.set({ g5TeamId: teamIds[team] })
						.where(and(eq(lobbyTeams.lobbyId, lobbyId), eq(lobbyTeams.team, team)));
				}
			}

			// 4. The match. Its id is stored at once, so a retry never creates a second one.
			matchId = await api.createMatch(matchPayload(lobby, teamIds, serverId));
			await record({ g5MatchId: matchId });
		}

		// 5. Done: launched (an end state; the lobby frees its members).
		const done = await mutate(db, lobbyId, (_tx, l) =>
			l.launchStartedAt?.getTime() === now.getTime() && l.state === 'ready'
				? { ok: true, patch: { state: 'launched', launchStartedAt: null, launchError: null } }
				: { ok: false, error: 'bad_transition' }
		);
		if (!done.ok) throw new ClaimLost();
		return { ok: true, matchId };
	} catch (e) {
		if (e instanceof ClaimLost) {
			return failed(
				'launch_failed',
				'The lobby changed during the launch. Check it and launch again.'
			);
		}
		const message =
			e instanceof G5ApiError ? e.message : `Launch failed: ${(e as Error).message ?? String(e)}`;
		return release(message, 'launch_failed');
	}

	/** Ends a failed attempt: the lobby stays ready and shows why. */
	async function release(message: string, error: LobbyError): Promise<LaunchResult> {
		await mutate(db, lobbyId, (_tx, l) =>
			l.launchStartedAt?.getTime() === now.getTime()
				? { ok: true, patch: { launchStartedAt: null, launchError: message } }
				: { ok: false, error: 'bad_transition' }
		);
		return { ok: false, error, message };
	}
}

// ---------- servers

export type LaunchServer = { id: number; name: string; address: string | null };

/** For the launch screen: servers G5API reports available, filtered to those a site admin enabled. */
export async function launchServers(db: Db, api: G5Api): Promise<LaunchServer[]> {
	const [available, enabled] = await Promise.all([
		api.listAvailableServers(),
		db.select().from(gameServers).where(eq(gameServers.enabled, true))
	]);
	const ok = new Set(enabled.map((s) => s.g5ServerId));
	return available
		.filter((s): s is typeof s & { id: number } => typeof s.id === 'number' && ok.has(s.id))
		.map((s) => ({
			id: s.id,
			name: s.display_name ?? `Server ${s.id}`,
			address: s.ip_string && s.port ? `${s.ip_string}:${s.port}` : null
		}));
}

export type AdminServer = LaunchServer & {
	enabled: boolean;
	inUse: boolean;
	public: boolean;
	/** Known to the app but missing from G5API's list. */
	missing: boolean;
};

const flag = (v: unknown) => v === 1 || v === true;

/** For /admin/servers: every server the site admin's G5API account sees, plus whether lobbies may use it. */
export async function adminServers(db: Db, api: G5Api): Promise<AdminServer[]> {
	const [all, known] = await Promise.all([api.listServers(), db.select().from(gameServers)]);
	const byId = new Map(known.map((k) => [k.g5ServerId, k]));
	const listed: AdminServer[] = all
		.filter((s): s is typeof s & { id: number } => typeof s.id === 'number')
		.map((s) => ({
			id: s.id,
			name: s.display_name ?? `Server ${s.id}`,
			address: s.ip_string && s.port ? `${s.ip_string}:${s.port}` : null,
			enabled: byId.get(s.id)?.enabled ?? false,
			inUse: flag(s.in_use),
			public: flag(s.public_server),
			missing: false
		}));
	const missing = known
		.filter((k) => !listed.some((s) => s.id === k.g5ServerId))
		.map((k) => ({
			id: k.g5ServerId,
			name: k.displayName,
			address: null,
			enabled: k.enabled,
			inUse: false,
			public: false,
			missing: true
		}));
	return [...listed, ...missing];
}

export async function setServerEnabled(
	db: Db,
	server: { id: number; name: string },
	enabled: boolean
) {
	await db
		.insert(gameServers)
		.values({ g5ServerId: server.id, displayName: server.name, enabled })
		.onConflictDoUpdate({
			target: gameServers.g5ServerId,
			set: { displayName: server.name, enabled, updatedAt: new Date() }
		});
}
