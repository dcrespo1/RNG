// Lobby service: every state change runs in one transaction that locks the lobby row, applies the
// pure rules, bumps `version`, and queues a NOTIFY (Postgres delivers it only on commit).
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { lobbies, lobbyMembers, users } from '../db/schema';
import {
	ACTIVE_STATES,
	type LobbyRole,
	type LobbySnapshot,
	type LobbyState
} from '../../lobby/types';
import { generateCode } from './codes';
import {
	checkOpen,
	countRoles,
	decideJoinRole,
	nextAdmin,
	validateSettings,
	type LobbyError
} from './rules';

export const LOBBY_CHANNEL = 'lobby_events';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Lobby = typeof lobbies.$inferSelect;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: LobbyError };

const err = (error: LobbyError) => ({ ok: false as const, error });
const activeStates = ACTIVE_STATES as LobbyState[];

// ---------- reads

async function snapshot(db: Db | Tx, lobby: Lobby): Promise<LobbySnapshot> {
	const members = await db
		.select({
			steamId: lobbyMembers.steamId,
			role: lobbyMembers.role,
			joinedAt: lobbyMembers.joinedAt,
			personaName: users.personaName,
			avatarUrl: users.avatarUrl
		})
		.from(lobbyMembers)
		.innerJoin(users, eq(users.steamId, lobbyMembers.steamId))
		.where(eq(lobbyMembers.lobbyId, lobby.id))
		.orderBy(asc(lobbyMembers.joinedAt), asc(lobbyMembers.steamId));
	return {
		id: lobby.id,
		code: lobby.code,
		state: lobby.state,
		version: lobby.version,
		adminSteamId: lobby.adminSteamId,
		teamSize: lobby.teamSize,
		spectatorSlots: lobby.spectatorSlots,
		members: members.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() }))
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

// ---------- writes

/** Serializes one user's create/join calls, so the one-active-lobby rule can't be raced. */
async function lockUser(tx: Tx, steamId: string) {
	await tx.execute(sql`select 1 from users where steam_id = ${steamId} for update`);
}

async function touch(tx: Tx, lobbyId: string, patch: Partial<Lobby> = {}) {
	const [row] = await tx
		.update(lobbies)
		.set({ ...patch, version: sql`${lobbies.version} + 1` })
		.where(eq(lobbies.id, lobbyId))
		.returning({ version: lobbies.version });
	await tx.execute(
		sql`select pg_notify(${LOBBY_CHANNEL}, ${JSON.stringify({ lobbyId, version: row.version })})`
	);
}

/**
 * Locks the lobby row for the rest of the transaction and runs `fn`. When `fn` succeeds, the
 * version is bumped and an event is queued; when it fails, nothing was written.
 */
type Mutation = { ok: true; patch?: Partial<Lobby> } | { ok: false; error: LobbyError };

async function mutate(
	db: Db,
	lobbyId: string,
	fn: (tx: Tx, lobby: Lobby) => Promise<Mutation>
): Promise<Result> {
	return db.transaction(async (tx) => {
		const [lobby] = await tx.select().from(lobbies).where(eq(lobbies.id, lobbyId)).for('update');
		if (!lobby) return err('not_found');
		const res = await fn(tx, lobby);
		if (!res.ok) return res;
		await touch(tx, lobbyId, res.patch);
		return { ok: true as const };
	});
}

const members = (tx: Tx, lobbyId: string) =>
	tx
		.select({
			steamId: lobbyMembers.steamId,
			role: lobbyMembers.role,
			joinedAt: lobbyMembers.joinedAt
		})
		.from(lobbyMembers)
		.where(eq(lobbyMembers.lobbyId, lobbyId));

const isUniqueViolation = (e: unknown): boolean => {
	const c = e as { code?: string; cause?: unknown };
	return c?.code === '23505' || (!!c?.cause && isUniqueViolation(c.cause));
};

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
				await tx.execute(
					sql`select pg_notify(${LOBBY_CHANNEL}, ${JSON.stringify({ lobbyId: lobby.id, version: lobby.version })})`
				);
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

		const current = await members(tx, lobbyId);
		const mine = current.find((m) => m.steamId === actor);
		if (mine) return { ok: true as const, role: mine.role, alreadyMember: true };

		const closed = checkOpen(lobby.state);
		if (closed) return err(closed);
		if (await findActiveLobbyFor(tx, actor)) return err('in_other_lobby');

		const decision = decideJoinRole(lobby, countRoles(current), preferred);
		if ('error' in decision) return err(decision.error);

		await tx.insert(lobbyMembers).values({ lobbyId, steamId: actor, role: decision.role });
		await touch(tx, lobbyId);
		return { ok: true as const, role: decision.role };
	});
}

export function leaveLobby(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		const current = await members(tx, lobbyId);
		if (!current.some((m) => m.steamId === actor)) return err('not_member');
		await tx
			.delete(lobbyMembers)
			.where(and(eq(lobbyMembers.lobbyId, lobbyId), eq(lobbyMembers.steamId, actor)));

		if (lobby.adminSteamId !== actor) return { ok: true };
		const heir = nextAdmin(current, actor);
		// Last one out of a lobby still in play turns off the lights.
		if (!heir) {
			return {
				ok: true,
				patch: activeStates.includes(lobby.state) ? { state: 'cancelled' } : {}
			};
		}
		return { ok: true, patch: { adminSteamId: heir } };
	});
}

export function kickMember(
	db: Db,
	lobbyId: string,
	actor: string,
	target: string
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		if (target === actor) return err('cannot_kick_self');
		if (!activeStates.includes(lobby.state)) return err('not_open');
		const removed = await tx
			.delete(lobbyMembers)
			.where(and(eq(lobbyMembers.lobbyId, lobbyId), eq(lobbyMembers.steamId, target)))
			.returning({ steamId: lobbyMembers.steamId });
		return removed.length ? { ok: true } : err('not_member');
	});
}

export function cancelLobby(db: Db, lobbyId: string, actor: string): Promise<Result> {
	return mutate(db, lobbyId, (_tx, lobby) => {
		if (lobby.adminSteamId !== actor) return Promise.resolve(err('not_lobby_admin'));
		if (!activeStates.includes(lobby.state)) return Promise.resolve(err('not_open'));
		return Promise.resolve({ ok: true, patch: { state: 'cancelled' } });
	});
}

export function updateSettings(
	db: Db,
	lobbyId: string,
	actor: string,
	expectedVersion: number,
	next: { teamSize: number; spectatorSlots: number }
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		if (lobby.adminSteamId !== actor) return err('not_lobby_admin');
		const closed = checkOpen(lobby.state);
		if (closed) return err(closed);
		if (lobby.version !== expectedVersion) return err('stale');
		const problem = validateSettings(next, countRoles(await members(tx, lobbyId)));
		if (problem) return err(problem);
		return { ok: true, patch: next };
	});
}

/** A member switches between player and spectator, if a slot of the other kind is free. */
export function switchRole(
	db: Db,
	lobbyId: string,
	actor: string,
	role: LobbyRole
): Promise<Result> {
	return mutate(db, lobbyId, async (tx, lobby) => {
		const closed = checkOpen(lobby.state);
		if (closed) return err(closed);
		const current = await members(tx, lobbyId);
		const mine = current.find((m) => m.steamId === actor);
		if (!mine) return err('not_member');
		if (mine.role === role) return { ok: true };
		const others = countRoles(current.filter((m) => m.steamId !== actor));
		const decision = decideJoinRole(lobby, others, role);
		if ('error' in decision) return err(decision.error);
		await tx
			.update(lobbyMembers)
			.set({ role })
			.where(and(eq(lobbyMembers.lobbyId, lobbyId), eq(lobbyMembers.steamId, actor)));
		return { ok: true };
	});
}
