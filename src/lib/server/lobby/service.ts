// Lobby service: every state change runs in one transaction that locks the lobby row, applies the
// pure rules, bumps `version`, and queues a NOTIFY (Postgres delivers it only on commit).
import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { lobbies, lobbyMembers, lobbyTeams, maps, users, vetoSteps, vetoVotes } from '../db/schema';
import {
	ACTIVE_STATES,
	TEAM_NAME_MAX,
	VETO_STEP_SECONDS,
	type MapInfo,
	type VetoMethod,
	type VetoView,
	type LobbyRole,
	type LobbySnapshot,
	type LobbyState,
	type MapMode,
	type PickOrder,
	type Series,
	type TeamMode,
	type TeamNo
} from '../../lobby/types';
import { applyPick, checkStart, onTheClock, type DraftState } from '../draft/engine';
import {
	isTestPlayer,
	TEST_PLAYER_MAX,
	testPlayerId,
	testPlayerName
} from '../../lobby/test-players';
import { coinFlip, cryptoRng, randomSplit, type Rng, type Split } from '../draft/random';
import { generateCode } from './codes';
import {
	checkOpen,
	countRoles,
	decideJoinRole,
	nextAdmin,
	validateSettings,
	type LobbyError
} from './rules';
import { canTransition } from './state';
import { validateFixedMaps } from '../maps/rules';
import { shownIconVersion, shownImageVersion } from '../maps/service';
import {
	apply as applyVeto,
	current as vetoCurrent,
	isDone as vetoIsDone,
	sequenceFor,
	tally,
	type Choice,
	type Entry,
	type VetoError,
	type VetoState,
	type VetoTeam
} from '../veto/engine';

export const LOBBY_CHANNEL = 'lobby_events';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Lobby = typeof lobbies.$inferSelect;
type MemberRow = typeof lobbyMembers.$inferSelect;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: LobbyError };

const err = (error: LobbyError) => ({ ok: false as const, error });
const activeStates = ACTIVE_STATES as LobbyState[];
const asTeam = (n: number | null): TeamNo | null => (n === 1 || n === 2 ? n : null);

// ---------- draft state, rebuilt from rows

function draftStateOf(lobby: Lobby, members: MemberRow[]): DraftState | null {
	const firstPick = asTeam(lobby.firstPick);
	const cap1 = members.find((m) => m.isCaptain && m.team === 1);
	const cap2 = members.find((m) => m.isCaptain && m.team === 2);
	if (lobby.teamMode !== 'draft' || !firstPick || !cap1 || !cap2) return null;
	const players = members.filter((m) => m.role === 'player');
	return {
		teamSize: lobby.teamSize,
		order: lobby.pickOrder,
		firstPick,
		captains: { 1: cap1.steamId, 2: cap2.steamId },
		pool: players.filter((m) => !m.isCaptain).map((m) => m.steamId),
		picks: players
			.filter((m) => m.pickIndex !== null && asTeam(m.team))
			.sort((a, b) => a.pickIndex! - b.pickIndex!)
			.map((m) => ({ team: asTeam(m.team)!, steamId: m.steamId }))
	};
}

// ---------- reads

async function memberRows(db: Db | Tx, lobbyId: string) {
	return db
		.select()
		.from(lobbyMembers)
		.where(eq(lobbyMembers.lobbyId, lobbyId))
		.orderBy(asc(lobbyMembers.joinedAt), asc(lobbyMembers.steamId));
}

async function snapshot(db: Db | Tx, lobby: Lobby, now = new Date()): Promise<LobbySnapshot> {
	const [rows, profiles, teamRows, steps] = await Promise.all([
		memberRows(db, lobby.id),
		db
			.select({
				steamId: users.steamId,
				personaName: users.personaName,
				avatarUrl: users.avatarUrl
			})
			.from(lobbyMembers)
			.innerJoin(users, eq(users.steamId, lobbyMembers.steamId))
			.where(eq(lobbyMembers.lobbyId, lobby.id)),
		db.select().from(lobbyTeams).where(eq(lobbyTeams.lobbyId, lobby.id)),
		vetoRows(db, lobby.id)
	]);
	const info = await mapInfo(db, [...steps.map((r) => r.mapId), ...(lobby.vetoPool ?? [])]);
	const veto = await vetoView(db, lobby, steps, info, now);
	const profile = new Map(profiles.map((p) => [p.steamId, p]));
	const name = (t: TeamNo) => teamRows.find((r) => r.team === t)?.name;
	const draft = lobby.state === 'teams' ? draftStateOf(lobby, rows) : null;
	return {
		id: lobby.id,
		code: lobby.code,
		state: lobby.state,
		version: lobby.version,
		adminSteamId: lobby.adminSteamId,
		teamSize: lobby.teamSize,
		spectatorSlots: lobby.spectatorSlots,
		teamMode: lobby.teamMode,
		pickOrder: lobby.pickOrder,
		series: lobby.series,
		mapMode: lobby.mapMode,
		wingman: lobby.wingman,
		maps: playedMaps(steps, info),
		members: rows.map((m) => ({
			steamId: m.steamId,
			personaName: profile.get(m.steamId)?.personaName ?? m.steamId,
			avatarUrl: profile.get(m.steamId)?.avatarUrl ?? null,
			role: m.role,
			joinedAt: m.joinedAt.toISOString(),
			team: asTeam(m.team),
			isCaptain: m.isCaptain,
			pickIndex: m.pickIndex
		})),
		teams: name(1) && name(2) ? { 1: name(1)!, 2: name(2)! } : null,
		draft: draft ? { onTheClock: onTheClock(draft), firstPick: draft.firstPick } : null,
		veto,
		launch: {
			launching: launchClaimed(lobby, now),
			error: lobby.launchError,
			matchId: lobby.g5MatchId,
			serverName: lobby.serverName,
			serverAddress: lobby.serverAddress
		}
	};
}

type VetoRow = typeof vetoSteps.$inferSelect;

function vetoRows(db: Db | Tx, lobbyId: string): Promise<VetoRow[]> {
	return db
		.select()
		.from(vetoSteps)
		.where(eq(vetoSteps.lobbyId, lobbyId))
		.orderBy(asc(vetoSteps.idx));
}

async function mapInfo(db: Db | Tx, ids: number[]): Promise<Map<number, MapInfo>> {
	if (!ids.length) return new Map();
	const rows = await db
		.select({
			id: maps.id,
			name: maps.name,
			displayName: maps.displayName,
			imageVersion: shownImageVersion,
			iconVersion: shownIconVersion
		})
		.from(maps)
		.where(inArray(maps.id, [...new Set(ids)]));
	return new Map(rows.map((r) => [r.id, r]));
}

/** Maps to be played, in order: picks, then the decider; side steps set the side of their map. */
function playedMaps(steps: VetoRow[], info: Map<number, MapInfo>): LobbySnapshot['maps'] {
	const out: LobbySnapshot['maps'] = [];
	for (const r of steps) {
		const m = info.get(r.mapId);
		if (!m) continue;
		if (r.action === 'pick' || r.action === 'decider') {
			const pickedBy = r.action === 'pick' && r.method !== 'admin' ? asTeam(r.team) : null;
			out.push({ ...m, side: r.side ?? 'knife', sideTeam: null, pickedBy });
		} else if (r.action === 'side') {
			const target = out.find((p) => p.id === r.mapId);
			if (target && r.side) Object.assign(target, { side: r.side, sideTeam: asTeam(r.team) });
		}
	}
	return out;
}

// ---------- veto state, rebuilt from rows

const VETO_STEP_MS = VETO_STEP_SECONDS * 1000;
const deadlineFrom = (now: Date) => new Date(now.getTime() + VETO_STEP_MS);

const vetoLetter = (lobby: Lobby, team: number | null): VetoTeam =>
	team === lobby.vetoTeamA ? 'A' : 'B';
const vetoTeamNo = (lobby: Lobby, t: VetoTeam): TeamNo =>
	(t === 'A' ? lobby.vetoTeamA : 3 - lobby.vetoTeamA!) as TeamNo;

function vetoStateOf(lobby: Lobby, steps: VetoRow[]): VetoState | null {
	if (lobby.mapMode !== 'veto' || !lobby.vetoTeamA || !lobby.vetoPool) return null;
	const seq = sequenceFor(lobby.series, lobby.wingman, lobby.vetoPool.length);
	if ('error' in seq) return null;
	const log: Entry[] = steps.map((r): Entry => {
		if (r.action === 'decider') return { action: 'decider', mapId: r.mapId };
		const team = vetoLetter(lobby, r.team);
		if (r.action === 'side') {
			return { action: 'side', team, mapId: r.mapId, side: r.side === 't' ? 't' : 'ct' };
		}
		return { action: r.action, team, mapId: r.mapId };
	});
	return { sequence: seq.sequence, pool: lobby.vetoPool, log };
}

async function vetoView(
	db: Db | Tx,
	lobby: Lobby,
	steps: VetoRow[],
	info: Map<number, MapInfo>,
	now: Date
): Promise<VetoView | null> {
	const state = vetoStateOf(lobby, steps);
	if (!state) return null;
	const cur = vetoCurrent(state);
	const votes =
		cur && lobby.teamMode === 'random'
			? await db
					.select({ steamId: vetoVotes.steamId, mapId: vetoVotes.mapId, side: vetoVotes.side })
					.from(vetoVotes)
					.where(and(eq(vetoVotes.lobbyId, lobby.id), eq(vetoVotes.stepIdx, cur.idx)))
			: [];
	return {
		teamA: lobby.vetoTeamA as TeamNo,
		mode: lobby.teamMode === 'draft' ? 'captain' : 'vote',
		pool: state.pool.map((id) => info.get(id)).filter((m): m is MapInfo => !!m),
		sequence: state.sequence.map((st) => ({ team: vetoTeamNo(lobby, st.team), action: st.action })),
		steps: steps.map((r) => ({
			idx: r.idx,
			team: asTeam(r.team),
			action: r.action,
			mapId: r.mapId,
			side: r.side,
			method: r.method,
			actorSteamId: r.actorSteamId
		})),
		current:
			cur && lobby.vetoDeadline
				? {
						idx: cur.idx,
						team: vetoTeamNo(lobby, cur.team),
						action: cur.action,
						mapId: cur.mapId,
						msLeft: Math.max(0, lobby.vetoDeadline.getTime() - now.getTime())
					}
				: null,
		votes: votes.map((v) => ({
			steamId: v.steamId,
			mapId: v.mapId,
			side: v.side === 'ct' || v.side === 't' ? v.side : null
		}))
	};
}

/** The lobby a code points at: the active one if any, otherwise the most recent finished one. */
export async function getLobbyByCode(db: Db, code: string): Promise<LobbySnapshot | null> {
	const [lobby] = await db
		.select()
		.from(lobbies)
		.where(eq(lobbies.code, code))
		.orderBy(
			sql`case when ${lobbies.state} in ('launched', 'cancelled') then 1 else 0 end`,
			desc(lobbies.createdAt)
		)
		.limit(1);
	return lobby ? snapshot(db, lobby) : null;
}

export async function getLobbyById(db: Db, id: string): Promise<LobbySnapshot | null> {
	const [lobby] = await db.select().from(lobbies).where(eq(lobbies.id, id));
	return lobby ? snapshot(db, lobby) : null;
}

/** The active lobby a user is in, if any. A user is in at most one active lobby at a time. */
export async function findActiveLobbyFor(db: Db | Tx, steamId: string) {
	const [row] = await db
		.select({ id: lobbies.id, code: lobbies.code })
		.from(lobbyMembers)
		.innerJoin(lobbies, eq(lobbies.id, lobbyMembers.lobbyId))
		.where(and(eq(lobbyMembers.steamId, steamId), inArray(lobbies.state, activeStates)))
		.limit(1);
	return row ?? null;
}

// ---------- write plumbing

/** Serializes one user's create/join calls, so the one-active-lobby rule can't be raced. */
async function lockUser(tx: Tx, steamId: string) {
	await tx.execute(sql`select 1 from users where steam_id = ${steamId} for update`);
}

async function notify(tx: Tx, lobbyId: string, version: number) {
	await tx.execute(
		sql`select pg_notify(${LOBBY_CHANNEL}, ${JSON.stringify({ lobbyId, version })})`
	);
}

async function touch(tx: Tx, lobby: Lobby, patch: Partial<Lobby> = {}) {
	if (patch.state && !canTransition(lobby.state, patch.state)) {
		throw new Error(`illegal lobby transition ${lobby.state} → ${patch.state}`);
	}
	const [row] = await tx
		.update(lobbies)
		.set({ ...patch, version: sql`${lobbies.version} + 1` })
		.where(eq(lobbies.id, lobby.id))
		.returning({ version: lobbies.version });
	await notify(tx, lobby.id, row.version);
}

export type Mutation = { ok: true; patch?: Partial<Lobby> } | { ok: false; error: LobbyError };
export type { Tx, Lobby, MemberRow };

/**
 * Locks the lobby row for the rest of the transaction and runs `fn`. When `fn` succeeds, the
 * version is bumped and an event is queued; when it fails, nothing was written.
 */
export async function mutate(
	db: Db,
	lobbyId: string,
	fn: (tx: Tx, lobby: Lobby, members: MemberRow[]) => Mutation | Promise<Mutation>
): Promise<Result> {
	return db.transaction(async (tx) => {
		const [lobby] = await tx.select().from(lobbies).where(eq(lobbies.id, lobbyId)).for('update');
		if (!lobby) return err('not_found');
		const res = await fn(tx, lobby, await memberRows(tx, lobbyId));
		if (!res.ok) return res;
		await touch(tx, lobby, res.patch);
		return { ok: true as const };
	});
}

const memberWhere = (lobbyId: string, steamId: string) =>
	and(eq(lobbyMembers.lobbyId, lobbyId), eq(lobbyMembers.steamId, steamId));

/**
 * Forgets formed teams (assignments, picks, names, coin flip). Captain choices survive, so a
 * draft can be restarted quickly. Returns the lobby patch that goes with it.
 */
async function clearTeams(tx: Tx, lobby: Lobby): Promise<Partial<Lobby>> {
	await tx
		.update(lobbyMembers)
		.set({ team: null, pickIndex: null })
		.where(eq(lobbyMembers.lobbyId, lobby.id));
	await tx.delete(lobbyTeams).where(eq(lobbyTeams.lobbyId, lobby.id));
	return {
		...(await clearMaps(tx, lobby.id)),
		firstPick: null,
		...(lobby.state === 'open' ? {} : { state: 'open' as const })
	};
}

/**
 * Forgets chosen maps and any veto (log, votes, coin flip, frozen pool, timer), and any half-done
 * launch: a match created for the old configuration must not be reused.
 */
async function clearMaps(tx: Tx, lobbyId: string): Promise<Partial<Lobby>> {
	await tx.delete(vetoSteps).where(eq(vetoSteps.lobbyId, lobbyId));
	await tx.delete(vetoVotes).where(eq(vetoVotes.lobbyId, lobbyId));
	return {
		vetoTeamA: null,
		vetoPool: null,
		vetoDeadline: null,
		g5MatchId: null,
		launchError: null,
		// Cancels a running launch: its writes only apply while its claim stands.
		launchStartedAt: null
	};
}

/** A launch claim expires, so a crash mid-launch can't wedge the lobby. */
export const LAUNCH_CLAIM_MS = 2 * 60_000;
export const launchClaimed = (lobby: Pick<Lobby, 'launchStartedAt'>, now = new Date()) =>
	!!lobby.launchStartedAt && now.getTime() - lobby.launchStartedAt.getTime() < LAUNCH_CLAIM_MS;

const teamsFormed = (members: MemberRow[]) => members.some((m) => m.team !== null);

/** Names new teams: the lobby admin's chosen names, else the given defaults. */
async function setTeamNames(
	tx: Tx,
	lobby: Pick<Lobby, 'id' | 'team1Name' | 'team2Name'>,
	defaults: Record<TeamNo, string>
) {
	const chosen = { 1: lobby.team1Name, 2: lobby.team2Name };
	for (const team of [1, 2] as const) {
		await tx
			.insert(lobbyTeams)
			.values({ lobbyId: lobby.id, team, name: chosen[team] ?? defaults[team] })
			.onConflictDoNothing();
	}
}

const isUniqueViolation = (e: unknown): boolean => {
	const c = e as { code?: string; cause?: unknown };
	return c?.code === '23505' || (!!c?.cause && isUniqueViolation(c.cause));
};

// ---------- membership

export async function createLobby(
	db: Db,
	actor: string
): Promise<Result<{ lobbyId: string; code: string }>> {
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			return await db.transaction(async (tx) => {
				await lockUser(tx, actor);
				if (await findActiveLobbyFor(tx, actor)) return err('in_other_lobby');
				const [lobby] = await tx
					.insert(lobbies)
					.values({ code: generateCode(), adminSteamId: actor })
					.returning();
				await tx.insert(lobbyMembers).values({ lobbyId: lobby.id, steamId: actor, role: 'player' });
				await notify(tx, lobby.id, lobby.version);
				return { ok: true as const, lobbyId: lobby.id, code: lobby.code };
			});
		} catch (e) {
			if (!isUniqueViolation(e)) throw e; // code collision: try another code
		}
	}
	throw new Error('Could not allocate a unique lobby code');
}

export async function joinLobby(
	db: Db,
	lobbyId: string,
	actor: string,
	preferred?: LobbyRole
): Promise<Result<{ role: LobbyRole; alreadyMember?: boolean }>> {
	// Lock order everywhere: user row, then lobby row.
	return db.transaction(async (tx) => {
		await lockUser(tx, actor);
		const [lobby] = await tx.select().from(lobbies).where(eq(lobbies.id, lobbyId)).for('update');
		if (!lobby) return err('not_found');

		const current = await memberRows(tx, lobbyId);
		const mine = current.find((m) => m.steamId === actor);
		if (mine) return { ok: true as const, role: mine.role, alreadyMember: true };

		const closed = checkOpen(lobby.state);
		if (closed) return err(closed);
		if (await findActiveLobbyFor(tx, actor)) return err('in_other_lobby');

		const decision = decideJoinRole(lobby, countRoles(current), preferred);
		if ('error' in decision) return err(decision.error);

		await tx.insert(lobbyMembers).values({ lobbyId, steamId: actor, role: decision.role });
		await touch(tx, lobby);
		return { ok: true as const, role: decision.role };
	});
}

/** A player leaving after teams formed breaks them: back to setup. Spectators don't matter. */
async function afterDeparture(tx: Tx, lobby: Lobby, departed: MemberRow) {
	return departed.role === 'player' && teamsFormed([departed]) ? clearTeams(tx, lobby) : {};
}

export function leaveLobby(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		const mine = current.find((m) => m.steamId === actor);
		if (!mine) return err('not_member');
		await tx.delete(lobbyMembers).where(memberWhere(lobbyId, actor));

		const heir = lobby.adminSteamId === actor ? nextAdmin(current, actor) : undefined;
		// Last one out of a lobby still in play turns off the lights.
		if (heir === null) {
			return {
				ok: true,
				patch: activeStates.includes(lobby.state) ? { state: 'cancelled' } : {}
			};
		}
		const patch = activeStates.includes(lobby.state) ? await afterDeparture(tx, lobby, mine) : {};
		return { ok: true, patch: heir ? { ...patch, adminSteamId: heir } : patch };
	});
}

export function kickMember(
	db: Db,
	lobbyId: string,
	actor: string,
	target: string
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (target === actor) return err('cannot_kick_self');
		if (!activeStates.includes(lobby.state)) return err('not_open');
		const victim = current.find((m) => m.steamId === target);
		if (!victim) return err('not_member');
		await tx.delete(lobbyMembers).where(memberWhere(lobbyId, target));
		return { ok: true, patch: await afterDeparture(tx, lobby, victim) };
	});
}

export function cancelLobby(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, (_tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (!activeStates.includes(lobby.state)) return err('not_open');
		return { ok: true, patch: { state: 'cancelled' } };
	});
}

// ---------- test players (TEST_PLAYERS=on; the route checks the flag)

/**
 * Lobby admin, setup: fills every free player slot with test players, so one person can try
 * shuffle, draft, veto and launch. Test players are users with reserved SteamID64s (see
 * lobby/test-players.ts); a test player is in at most one active lobby, like anyone else.
 */
export function addTestPlayers(
	db: Db,
	lobbyId: string,
	actor: string
): Promise<Result<{ added: number }>> {
	return db.transaction(async (tx) => {
		const [lobby] = await tx.select().from(lobbies).where(eq(lobbies.id, lobbyId)).for('update');
		if (!lobby) return err('not_found');
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		const closed = checkOpen(lobby.state);
		if (closed) return err(closed);
		const current = await memberRows(tx, lobbyId);
		const free = lobby.teamSize * 2 - countRoles(current).players;
		if (free <= 0) return err('full');

		const all = Array.from({ length: TEST_PLAYER_MAX }, (_, i) => i + 1);
		await tx
			.insert(users)
			.values(all.map((n) => ({ steamId: testPlayerId(n), personaName: testPlayerName(n) })))
			.onConflictDoNothing();
		// Lock the free test users first (skipping any another lobby is taking right now), then
		// drop those already in an active lobby: that read sees every commit made before the lock.
		const locked = await tx
			.select({ steamId: users.steamId })
			.from(users)
			.where(inArray(users.steamId, all.map(testPlayerId)))
			.orderBy(asc(users.steamId))
			.for('update', { skipLocked: true });
		const busy = await tx
			.select({ steamId: lobbyMembers.steamId })
			.from(lobbyMembers)
			.innerJoin(lobbies, eq(lobbies.id, lobbyMembers.lobbyId))
			.where(
				and(
					inArray(lobbyMembers.steamId, all.map(testPlayerId)),
					inArray(lobbies.state, activeStates)
				)
			);
		const taken = new Set(busy.map((b) => b.steamId));
		const pick = locked
			.map((r) => r.steamId)
			.filter((id) => !taken.has(id))
			.slice(0, free);
		if (!pick.length) return err('no_test_players');
		await tx
			.insert(lobbyMembers)
			.values(pick.map((steamId) => ({ lobbyId, steamId, role: 'player' as const })));
		await touch(tx, lobby);
		return { ok: true as const, added: pick.length };
	});
}

/** Lobby admin: removes every test player. Teams formed with them go back to setup. */
export function removeTestPlayers(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (!activeStates.includes(lobby.state)) return err('not_open');
		const bots = current.filter((m) => isTestPlayer(m.steamId));
		if (!bots.length) return err('not_member');
		await tx.delete(lobbyMembers).where(
			and(
				eq(lobbyMembers.lobbyId, lobbyId),
				inArray(
					lobbyMembers.steamId,
					bots.map((b) => b.steamId)
				)
			)
		);
		const brokeTeams = bots.some((b) => b.role === 'player' && b.team !== null);
		return { ok: true, patch: brokeTeams ? await clearTeams(tx, lobby) : {} };
	});
}

export type LobbySettings = {
	teamSize: number;
	spectatorSlots: number;
	/** Omitted: unchanged. */
	teamMode?: TeamMode;
	pickOrder?: PickOrder;
};

export function updateSettings(
	db: Db,
	lobbyId: string,
	actor: string,
	expectedVersion: number,
	settings: LobbySettings
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		const next = {
			...settings,
			teamMode: settings.teamMode ?? lobby.teamMode,
			pickOrder: settings.pickOrder ?? lobby.pickOrder
		};
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		const closed = checkOpen(lobby.state);
		if (closed) return err(closed);
		if (lobby.version !== expectedVersion) return err('stale');
		const problem = validateSettings(next, countRoles(current));
		if (problem) return err(problem);
		// A shuffled preview no longer fits a different size or mode.
		const changesTeams = next.teamSize !== lobby.teamSize || next.teamMode !== lobby.teamMode;
		const cleared = changesTeams && teamsFormed(current) ? await clearTeams(tx, lobby) : {};
		if (next.teamMode === 'random' && lobby.teamMode === 'draft') {
			await tx
				.update(lobbyMembers)
				.set({ isCaptain: false })
				.where(eq(lobbyMembers.lobbyId, lobbyId));
		}
		const wingman = next.teamSize === 2 ? lobby.wingman : false;
		return { ok: true, patch: { ...cleared, ...next, wingman } };
	});
}

/** A member switches between player and spectator, if a slot of the other kind is free. */
export function switchRole(
	db: Db,
	lobbyId: string,
	actor: string,
	role: LobbyRole
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		const closed = checkOpen(lobby.state);
		if (closed) return err(closed);
		const mine = current.find((m) => m.steamId === actor);
		if (!mine) return err('not_member');
		if (mine.role === role) return { ok: true };
		const others = countRoles(current.filter((m) => m.steamId !== actor));
		const decision = decideJoinRole(lobby, others, role);
		if ('error' in decision) return err(decision.error);
		const cleared = teamsFormed(current) ? await clearTeams(tx, lobby) : {};
		await tx
			.update(lobbyMembers)
			.set({ role, isCaptain: false })
			.where(memberWhere(lobbyId, actor));
		return { ok: true, patch: cleared };
	});
}

// ---------- team assignment

function adminInSetup(lobby: Lobby, actor: string, mode: TeamMode): LobbyError | null {
	if (lobby.adminSteamId !== actor) return 'not_lobby_admin';
	const closed = checkOpen(lobby.state);
	if (closed) return closed;
	if (lobby.teamMode !== mode) return 'wrong_mode';
	return null;
}

const playersOf = (members: MemberRow[]) => members.filter((m) => m.role === 'player');

/** Random mode: shuffle (or re-roll into a different split). Stays in setup until locked. */
export function shuffleTeams(
	db: Db,
	lobbyId: string,
	actor: string,
	rng: Rng = cryptoRng
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		const denied = adminInSetup(lobby, actor, 'random');
		if (denied) return err(denied);
		const players = playersOf(current);
		if (players.length !== lobby.teamSize * 2) return err('not_full');

		const previous: Split | undefined = teamsFormed(players)
			? {
					1: players.filter((m) => m.team === 1).map((m) => m.steamId),
					2: players.filter((m) => m.team === 2).map((m) => m.steamId)
				}
			: undefined;
		const split = randomSplit(
			players.map((m) => m.steamId),
			rng,
			previous
		);
		for (const team of [1, 2] as const) {
			await tx
				.update(lobbyMembers)
				.set({ team })
				.where(and(eq(lobbyMembers.lobbyId, lobbyId), inArray(lobbyMembers.steamId, split[team])));
		}
		await setTeamNames(tx, lobby, { 1: 'Team A', 2: 'Team B' });
		return { ok: true };
	});
}

/** Random mode: accept the current split and move to the teams state. */
export function lockTeams(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, (_tx, lobby, current) => {
		const denied = adminInSetup(lobby, actor, 'random');
		if (denied) return err(denied);
		const players = playersOf(current);
		if (players.length !== lobby.teamSize * 2) return err('not_full');
		if (!players.every((m) => m.team !== null)) return err('teams_not_formed');
		return { ok: true, patch: { state: 'teams' } };
	});
}

/** Draft mode, setup: mark or unmark a captain (at most two). */
export function setCaptain(
	db: Db,
	lobbyId: string,
	actor: string,
	target: string,
	on: boolean
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		const denied = adminInSetup(lobby, actor, 'draft');
		if (denied) return err(denied);
		const member = current.find((m) => m.steamId === target);
		if (!member) return err('not_member');
		if (member.isCaptain === on) return { ok: true };
		if (on && member.role !== 'player') return err('captain_not_player');
		if (on && current.filter((m) => m.isCaptain).length >= 2) return err('too_many_captains');
		await tx.update(lobbyMembers).set({ isCaptain: on }).where(memberWhere(lobbyId, target));
		return { ok: true };
	});
}

/** Draft mode: coin flip for first pick, captains take teams 1 and 2, lobby moves to teams. */
export function startDraft(
	db: Db,
	lobbyId: string,
	actor: string,
	rng: Rng = cryptoRng
): Promise<Result<{ firstPick?: TeamNo }>> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		const denied = adminInSetup(lobby, actor, 'draft');
		if (denied) return err(denied);
		const players = playersOf(current).map((m) => m.steamId);
		const captains = current.filter((m) => m.isCaptain);
		const problem = checkStart(
			lobby.teamSize,
			players,
			captains.map((c) => c.steamId)
		);
		if (problem === 'wrong_player_count') return err('not_full');
		if (problem) return err(problem);

		// Captains in join order are team 1 and team 2; the coin decides who picks first.
		for (const [i, c] of captains.entries()) {
			await tx
				.update(lobbyMembers)
				.set({ team: i + 1, pickIndex: null })
				.where(memberWhere(lobbyId, c.steamId));
		}
		const names = await tx
			.select({ steamId: users.steamId, name: users.personaName })
			.from(users)
			.where(
				inArray(
					users.steamId,
					captains.map((c) => c.steamId)
				)
			);
		const nameOf = (id: string) => names.find((n) => n.steamId === id)?.name ?? id;
		await setTeamNames(tx, lobby, {
			1: teamName(nameOf(captains[0].steamId)),
			2: teamName(nameOf(captains[1].steamId))
		});
		return { ok: true, patch: { state: 'teams', firstPick: coinFlip(rng) } };
	});
}

/** team_<captain persona>, trimmed to the name limit. */
export const teamName = (persona: string) => `team_${persona}`.slice(0, TEAM_NAME_MAX);

/** Draft: the captain on the clock picks a player. The server is the only judge of whose turn. */
export function draftPick(db: Db, lobbyId: string, actor: string, target: string): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		if (lobby.state !== 'teams' || lobby.teamMode !== 'draft') return err('not_in_draft');
		const state = draftStateOf(lobby, current);
		if (!state) return err('not_in_draft');
		const res = applyPick(state, actingFor(lobby, draftCaptainOnClock(state), actor), target);
		if ('error' in res) return err(res.error);
		const fresh = res.state.picks.slice(state.picks.length);
		for (const [i, p] of fresh.entries()) {
			await tx
				.update(lobbyMembers)
				.set({ team: p.team, pickIndex: state.picks.length + i })
				.where(memberWhere(lobbyId, p.steamId));
		}
		return { ok: true };
	});
}

const draftCaptainOnClock = (state: DraftState) => {
	const team = onTheClock(state);
	return team ? state.captains[team] : null;
};

/**
 * Who an action counts as: the lobby admin acts for a test player whose turn it is; everyone else
 * acts as themselves.
 */
const actingFor = (lobby: Lobby, turn: string | null, actor: string) =>
	turn && isTestPlayer(turn) && actor === lobby.adminSteamId ? turn : actor;

/** Lobby admin: back to setup from teams/maps/ready. Teams are forgotten, settings kept. */
export function resetToSetup(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, current) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (lobby.state === 'open') {
			if (!teamsFormed(current)) return err('already_in_setup');
			return { ok: true, patch: await clearTeams(tx, lobby) };
		}
		if (!canTransition(lobby.state, 'open')) return err('bad_transition');
		return { ok: true, patch: await clearTeams(tx, lobby) };
	});
}

export function renameTeam(
	db: Db,
	lobbyId: string,
	actor: string,
	team: TeamNo,
	name: string
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (!activeStates.includes(lobby.state)) return err('not_open');
		const clean = name.trim();
		if (!clean || clean.length > TEAM_NAME_MAX) return err('bad_name');
		// Kept on the lobby too, so the name survives teams being cleared and formed again.
		await tx
			.update(lobbyTeams)
			.set({ name: clean, updatedAt: new Date() })
			.where(and(eq(lobbyTeams.lobbyId, lobbyId), eq(lobbyTeams.team, team)));
		return { ok: true, patch: team === 1 ? { team1Name: clean } : { team2Name: clean } };
	});
}

// ---------- match format and maps

const teamsComplete = (lobby: Lobby, members: MemberRow[]) => {
	const players = playersOf(members);
	if (players.length !== lobby.teamSize * 2 || players.some((m) => m.team === null)) return false;
	const draft = draftStateOf(lobby, members);
	return !draft || onTheClock(draft) === null;
};

/**
 * Series, map mode and Wingman. Editable in setup and while teams are formed; locked once the
 * lobby moves to maps (reset or "change maps" to edit again).
 */
export function updateFormat(
	db: Db,
	lobbyId: string,
	actor: string,
	next: { series: Series; mapMode: MapMode; wingman: boolean }
): Promise<Result> {
	return mutate(db, lobbyId, (_tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (lobby.state !== 'open' && lobby.state !== 'teams') return err('not_open');
		if (next.wingman && lobby.teamSize !== 2) return err('wingman_needs_2v2');
		if (next.wingman && next.mapMode === 'veto' && next.series !== 'bo1') {
			return err('veto_wingman_bo1');
		}
		return { ok: true, patch: next };
	});
}

/** Teams are final: move on to map selection. */
export function continueToMaps(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, (_tx, lobby, current) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (lobby.state !== 'teams') return err('teams_incomplete');
		if (!teamsComplete(lobby, current)) return err('teams_incomplete');
		return { ok: true, patch: { state: 'maps' } };
	});
}

/** The ids of the maps a lobby may play: the Wingman pool or the active 5v5 pool. */
export async function offeredMapIds(db: Db | Tx, wingman: boolean): Promise<number[]> {
	const rows = await db
		.select({ id: maps.id })
		.from(maps)
		.where(wingman ? eq(maps.wingman, true) : eq(maps.active, true))
		.orderBy(asc(maps.sortOrder), asc(maps.id));
	return rows.map((r) => r.id);
}

/** Fixed mode: the lobby admin's maps, in play order. Sides are settled by knife round. */
export function chooseFixedMaps(
	db: Db,
	lobbyId: string,
	actor: string,
	mapIds: number[]
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (lobby.state !== 'maps') return err('bad_transition');
		if (lobby.mapMode !== 'fixed') return err('wrong_map_mode');
		const problem = validateFixedMaps(lobby.series, await offeredMapIds(tx, lobby.wingman), mapIds);
		if (problem) return err(problem);
		const cleared = await clearMaps(tx, lobbyId);
		await tx.insert(vetoSteps).values(
			mapIds.map((mapId, idx) => ({
				lobbyId,
				idx,
				team: null,
				action: 'pick' as const,
				mapId,
				side: 'knife' as const,
				actorSteamId: actor,
				method: 'admin' as const
			}))
		);
		return { ok: true, patch: { ...cleared, state: 'ready' } };
	});
}

/** From ready back to map selection, keeping the teams. */
export function changeMaps(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (lobby.state !== 'ready') return err('bad_transition');
		return { ok: true, patch: { ...(await clearMaps(tx, lobbyId)), state: 'maps' } };
	});
}

// ---------- map veto

type Clock = { now?: Date; rng?: Rng };

/** Lobby admin, maps state, veto mode: freeze the pool, flip the coin for Team A, start step 1. */
export function startVeto(
	db: Db,
	lobbyId: string,
	actor: string,
	{ now = new Date(), rng = cryptoRng }: Clock = {}
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (lobby.state !== 'maps') return err('bad_transition');
		if (lobby.mapMode !== 'veto') return err('wrong_map_mode');
		if (lobby.vetoTeamA) return err('veto_already_started');
		const pool = await offeredMapIds(tx, lobby.wingman);
		const seq = sequenceFor(lobby.series, lobby.wingman, pool.length);
		if ('error' in seq) return err(seq.error);
		await clearMaps(tx, lobbyId);
		return {
			ok: true,
			patch: { vetoTeamA: coinFlip(rng), vetoPool: pool, vetoDeadline: deadlineFrom(now) }
		};
	});
}

const vetoErrors: Record<VetoError, LobbyError> = {
	veto_done: 'veto_not_running',
	not_your_turn: 'not_your_turn',
	need_map: 'bad_choice',
	need_side: 'bad_choice',
	map_unavailable: 'map_unavailable'
};

/** Applies one step, appends its log rows (plus the decider), then arms the next timer or finishes. */
async function commitVetoStep(
	tx: Tx,
	lobby: Lobby,
	state: VetoState,
	team: VetoTeam,
	choice: Choice,
	method: VetoMethod,
	actor: string | null,
	now: Date
): Promise<Mutation> {
	const res = applyVeto(state, team, choice);
	if ('error' in res) return err(vetoErrors[res.error]);
	const fresh = res.state.log.slice(state.log.length);
	await tx.insert(vetoSteps).values(
		fresh.map((e, i) => ({
			lobbyId: lobby.id,
			idx: state.log.length + i,
			team: e.action === 'decider' ? null : vetoTeamNo(lobby, e.team),
			action: e.action,
			mapId: e.mapId,
			side: e.action === 'side' ? e.side : e.action === 'decider' ? ('knife' as const) : null,
			actorSteamId: e.action === 'decider' ? null : actor,
			method: e.action === 'decider' ? null : method,
			at: now
		}))
	);
	return {
		ok: true,
		patch: vetoIsDone(res.state)
			? { state: 'ready', vetoDeadline: null }
			: { vetoDeadline: deadlineFrom(now) }
	};
}

/**
 * A player acts on the running step. Draft lobbies: the acting team's captain decides on the spot.
 * Random lobbies: any player of the acting team casts (or changes) a vote, counted when time is up.
 * `stepIdx` is the step the player saw, so a late click can't land on the next step.
 */
export function vetoChoose(
	db: Db,
	lobbyId: string,
	actor: string,
	stepIdx: number,
	choice: Choice,
	{ now = new Date() }: Clock = {}
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby, members) => {
		if (lobby.state !== 'maps') return err('veto_not_running');
		const state = vetoStateOf(lobby, await vetoRows(tx, lobbyId));
		const cur = state && vetoCurrent(state);
		if (!state || !cur || !lobby.vetoDeadline) return err('veto_not_running');
		if (cur.idx !== stepIdx || lobby.vetoDeadline <= now) return err('veto_step_over');

		if (!members.some((m) => m.steamId === actor)) return err('not_member');
		const team = vetoTeamNo(lobby, cur.team);
		const onTeam = members.filter((m) => m.role === 'player' && m.team === team);
		const isAdmin = actor === lobby.adminSteamId;

		if (lobby.teamMode === 'draft') {
			const captain = onTeam.find((m) => m.isCaptain)?.steamId ?? null;
			const as = actingFor(lobby, captain, actor);
			if (as !== captain) {
				return err(onTeam.some((m) => m.steamId === actor) ? 'not_veto_captain' : 'not_your_turn');
			}
			return commitVetoStep(tx, lobby, state, cur.team, choice, 'captain', as, now);
		}

		// Vote mode: players of the acting team vote for themselves. A lobby admin who is not on
		// that team casts the vote of every test player on it instead.
		const voters = onTeam.some((m) => m.steamId === actor)
			? [actor]
			: isAdmin
				? onTeam.filter((m) => isTestPlayer(m.steamId)).map((m) => m.steamId)
				: [];
		if (!voters.length) return err('not_your_turn');

		const check = applyVeto(state, cur.team, choice);
		if ('error' in check) return err(vetoErrors[check.error]);
		const vote = {
			mapId: 'mapId' in choice ? choice.mapId : null,
			side: 'side' in choice ? choice.side : null
		};
		await tx
			.insert(vetoVotes)
			.values(voters.map((steamId) => ({ lobbyId, stepIdx, steamId, ...vote })))
			.onConflictDoUpdate({
				target: [vetoVotes.lobbyId, vetoVotes.stepIdx, vetoVotes.steamId],
				set: { mapId: sql`excluded.map_id`, side: sql`excluded.side`, updatedAt: now }
			});
		return { ok: true };
	});
}

/**
 * The running step's timer is up: count the team's votes (random lobbies), or choose at random
 * (no votes, or a captain who didn't act). A no-op unless the step really is due.
 */
export function resolveDueVeto(
	db: Db,
	lobbyId: string,
	{ now = new Date(), rng = cryptoRng }: Clock = {}
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.state !== 'maps' || !lobby.vetoDeadline || lobby.vetoDeadline > now) {
			return err('veto_not_running');
		}
		const state = vetoStateOf(lobby, await vetoRows(tx, lobbyId));
		const cur = state && vetoCurrent(state);
		if (!state || !cur) return err('veto_not_running');

		const votes =
			lobby.teamMode === 'random'
				? await tx
						.select({ mapId: vetoVotes.mapId, side: vetoVotes.side })
						.from(vetoVotes)
						.where(and(eq(vetoVotes.lobbyId, lobbyId), eq(vetoVotes.stepIdx, cur.idx)))
				: [];
		const outcome = tally(
			state,
			votes.map((v): Choice =>
				v.mapId !== null ? { mapId: v.mapId } : { side: v.side === 't' ? 't' : 'ct' }
			),
			rng
		);
		if (!outcome) return err('veto_not_running');
		return commitVetoStep(tx, lobby, state, cur.team, outcome.choice, outcome.method, null, now);
	});
}

/** Resolves every veto step whose timer is up. Run on a short interval by the server. */
export async function sweepVetoTimers(db: Db, now = new Date()): Promise<number> {
	const due = await db
		.select({ id: lobbies.id })
		.from(lobbies)
		.where(and(eq(lobbies.state, 'maps'), lte(lobbies.vetoDeadline, now)));
	let resolved = 0;
	for (const { id } of due) {
		if ((await resolveDueVeto(db, id, { now })).ok) resolved++;
	}
	return resolved;
}
