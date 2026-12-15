// Game servers: registering and managing them in G5API (as the site admin's own G5API account),
// and what lobbies may use. RNG's own table (game_servers) only records which G5API servers site
// admins offer to lobbies; everything else about a server lives in G5API.
//
// RCON passwords pass through to G5API and are never stored, logged or sent to a browser.
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '#lib/server/db/client.js';
import { gameServers } from '#lib/server/db/schema.js';
import type { G5Api, G5Server, G5SessionUser } from '#lib/server/g5api/client.js';

const flag = (v: unknown) => v === 1 || v === true;
const port = z.coerce.number().int().min(1).max(65535);

/** IPv4, IPv6 or a DNS name: whatever G5API's RCON client can reach. */
const HOST_RE =
	/^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$|^[0-9A-Fa-f:]{2,39}$/;

/** RCON passwords: printable, no whitespace (server.cfg and RCON clients choke on it). */
const RCON_RE = /^[\x21-\x7e]+$/;

const fields = {
	name: z.string().trim().min(1, 'Give the server a name.').max(64),
	host: z
		.string()
		.trim()
		.max(253)
		.regex(HOST_RE, 'Enter an IP address or a hostname, without a port.'),
	port,
	gotvPort: z.preprocess((v) => (v === '' || v == null ? undefined : v), port.optional())
};

const rcon = z
	.string()
	.min(1, 'Enter the RCON password.')
	.max(128)
	.regex(RCON_RE, 'RCON passwords are printable characters without spaces.');

export const registerForm = z.object({
	...fields,
	rcon,
	offer: z.preprocess((v) => v === 'on' || v === 'true', z.boolean())
});
export type RegisterInput = z.infer<typeof registerForm>;

/** Editing: an empty RCON password keeps the current one. */
export const updateForm = z.object({
	...fields,
	rcon: z.preprocess((v) => (v === '' || v == null ? undefined : v), rcon.optional())
});
export type UpdateInput = z.infer<typeof updateForm>;

/** The form's values to show again after a failed submit: never the RCON password. */
export function formValues(raw: Record<string, unknown>) {
	const str = (k: string) => (typeof raw[k] === 'string' ? raw[k] : '');
	return {
		name: str('name'),
		host: str('host'),
		port: str('port'),
		gotvPort: str('gotvPort'),
		offer: raw.offer === 'on' || raw.offer === 'true'
	};
}

/** May this G5API user edit, delete and ping the server? Its owner or a G5API super admin. */
export function canManage(server: Pick<G5Server, 'user_id'>, me: G5SessionUser): boolean {
	return flag(me.super_admin) || (me.id !== undefined && server.user_id === me.id);
}

/**
 * Registers the server in G5API, owned by the caller and public (every RNG member launches as
 * their own G5API account, and G5API only lets them use public servers). Optionally offers it to
 * lobbies straight away.
 */
export async function registerServer(
	db: Db,
	api: G5Api,
	input: RegisterInput
): Promise<{ id: number | null; reachable: boolean }> {
	const { id: created } = await api.createServer({
		display_name: input.name,
		ip_string: input.host,
		port: input.port,
		rcon_password: input.rcon,
		gotv_port: input.gotvPort,
		public_server: 1
	});
	// G5API leaves the id out when the server didn't answer over RCON; it saved the row anyway.
	const id =
		created ??
		(await api.listMyServers())
			.filter((s) => s.ip_string === input.host && s.port === input.port)
			.reduce<number | null>(
				(max, s) => (s.id !== undefined && s.id > (max ?? 0) ? s.id : max),
				null
			);
	if (id !== null && input.offer) await setServerEnabled(db, { id, name: input.name }, true);
	return { id, reachable: created !== null };
}

/** The editable fields of one server (no RCON password), if this user may manage it. */
export type EditableServer = {
	id: number;
	name: string;
	host: string;
	port: number;
	gotvPort: number | null;
	public: boolean;
	inUse: boolean;
};

export async function editableServer(
	api: G5Api,
	me: G5SessionUser,
	id: number
): Promise<EditableServer | 'not_found' | 'forbidden'> {
	const server = (await api.listServers()).find((s) => s.id === id);
	if (!server) return 'not_found';
	if (!canManage(server, me)) return 'forbidden';
	return {
		id,
		name: server.display_name ?? `Server ${id}`,
		host: server.ip_string ?? '',
		port: server.port ?? 27015,
		gotvPort: server.gotv_port ?? null,
		public: flag(server.public_server),
		inUse: flag(server.in_use)
	};
}

/** Updates the server in G5API (making it public) and keeps RNG's display name in step. */
export async function updateServer(db: Db, api: G5Api, id: number, input: UpdateInput) {
	await api.updateServer(id, {
		display_name: input.name,
		ip_string: input.host,
		port: input.port,
		gotv_port: input.gotvPort,
		rcon_password: input.rcon,
		public_server: 1
	});
	await db
		.update(gameServers)
		.set({ displayName: input.name, updatedAt: new Date() })
		.where(eq(gameServers.g5ServerId, id));
}

/** Deletes the server in G5API, then forgets it in RNG. */
export async function deleteServer(db: Db, api: G5Api, id: number) {
	await api.deleteServer(id);
	await db.delete(gameServers).where(eq(gameServers.g5ServerId, id));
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

export type AdminServer = {
	id: number;
	name: string;
	address: string | null;
	enabled: boolean;
	inUse: boolean;
	public: boolean;
	/** The site admin's G5API account may edit, delete and ping it. */
	manageable: boolean;
	owner: string | null;
	/** Offered to lobbies in RNG but no longer in G5API. */
	missing: boolean;
};

/** For /admin/servers: every server the site admin's G5API account sees, plus whether lobbies may use it. */
export async function adminServers(db: Db, api: G5Api, me: G5SessionUser): Promise<AdminServer[]> {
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
			manageable: canManage(s, me),
			// G5API adds the owner's name (usr.name) to every server row.
			owner: (s as { name?: unknown }).name?.toString() ?? null,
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
			manageable: false,
			owner: null,
			missing: true
		}));
	return [...listed, ...missing];
}

/** One server a lobby may use, as the lobby page shows it. */
export type LobbyServer = {
	id: number;
	name: string;
	/** unknown: the viewer isn't connected to G5API, so RNG can't ask. */
	state: 'free' | 'in_use' | 'unknown' | 'missing';
};

/**
 * The servers site admins offer to lobbies, and (when the viewer is connected to G5API) which of
 * them are free right now.
 */
export async function lobbyServers(db: Db, api: G5Api | null): Promise<LobbyServer[]> {
	const enabled = await db
		.select()
		.from(gameServers)
		.where(eq(gameServers.enabled, true))
		.orderBy(gameServers.displayName);
	if (!api)
		return enabled.map((s) => ({ id: s.g5ServerId, name: s.displayName, state: 'unknown' }));
	const listed = new Map((await api.listServers()).map((s) => [s.id, s]));
	return enabled.map((k) => {
		const s = listed.get(k.g5ServerId);
		return {
			id: k.g5ServerId,
			name: s?.display_name ?? k.displayName,
			state: !s ? 'missing' : flag(s.in_use) ? 'in_use' : 'free'
		};
	});
}
