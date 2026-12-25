// Registering and managing game servers against a fake G5API.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../db/client';
import { gameServers } from '../db/schema';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import type { SessionUser } from '../auth/session';
import { createG5Api } from '../g5api/client';
import {
	adminServers,
	canManage,
	deleteServer,
	editableServer,
	findDuplicate,
	freeServer,
	lobbyServers,
	registerForm,
	registerServer,
	removeServer,
	setServerEnabled,
	updateForm,
	updateServer
} from './service';

const db = createDb(TEST_DATABASE_URL);
beforeEach(() => truncateAll(db.$client));
afterAll(() => db.$client.end());

const ME: SessionUser = {
	g5Id: 1,
	steamId: '76561198000000001',
	personaName: 'Me',
	avatarUrl: null,
	isAdmin: false
};
const SUPER: SessionUser = { ...ME, g5Id: 9, isAdmin: true };

type Row = Record<string, unknown> & { id: number };

/**
 * A fake G5API holding a server table. `pingable` decides whether RCON answers. `admin: false`
 * lists servers as G5API shows them to a non-admin: no address on other users' servers.
 */
function fakeG5({ pingable = true, admin = true } = {}) {
	const rows: Row[] = [
		{
			id: 5,
			user_id: 1,
			name: 'Me',
			display_name: 'Mine',
			ip_string: '10.0.0.5',
			port: 27015,
			in_use: 0,
			public_server: 1
		},
		{
			id: 8,
			user_id: 2,
			name: 'Bob',
			display_name: 'Bob box',
			ip_string: '10.0.0.6',
			port: 27015,
			in_use: 1,
			public_server: 1
		}
	];
	// Match 40 is still open on Bob's server (8): its series end never reached G5API.
	const matches: Row[] = [
		{ id: 30, server_id: 8, end_time: '2026-12-19T20:00:00Z', cancelled: 0, forfeit: 0 },
		{ id: 40, server_id: 8, end_time: null, cancelled: 0, forfeit: 0 },
		{ id: 41, server_id: 5, end_time: null, cancelled: 0, forfeit: 0 }
	];
	const bodies: { key: string; body: unknown }[] = [];
	let nextId = 20;
	const fetchFn = (async (req: Request) => {
		const url = new URL(req.url);
		const key = `${req.method} ${url.pathname}`;
		const text = await req.text();
		const body = text ? (JSON.parse(text) as Record<string, unknown>[]) : null;
		bodies.push({ key, body });
		const status = /^\/servers\/(\d+)\/status$/.exec(url.pathname);
		if (req.method === 'GET' && status) {
			return pingable
				? Response.json({ message: 'Server is alive and up to date.' })
				: Response.json({ message: 'Server did not respond in 2500 ms.' }, { status: 408 });
		}
		const cancel = /^\/matches\/(\d+)\/cancel$/.exec(url.pathname);
		if (req.method === 'GET' && cancel) {
			const m = matches.find((x) => x.id === Number(cancel[1]))!;
			m.cancelled = 1;
			m.end_time = '2026-12-20T12:00:00Z';
			const server = rows.find((r) => r.id === m.server_id);
			if (server) server.in_use = 0;
			return Response.json({ message: 'Match has been cancelled successfully.' });
		}
		switch (key) {
			case 'GET /matches':
				return Response.json({ matches });
			case 'GET /servers':
				return Response.json({
					// Like G5API: non-admins get public servers only, with no address or owner id, their
					// own included (those come from /servers/myservers).
					servers: admin
						? rows
						: rows
								.filter((r) => r.public_server)
								.map((r) => ({
									id: r.id,
									display_name: r.display_name,
									name: r.name,
									in_use: r.in_use,
									public_server: r.public_server
								}))
				});
			case 'GET /servers/myservers':
				return Response.json({ servers: rows.filter((r) => r.user_id === 1) });
			case 'POST /servers': {
				const id = nextId++;
				rows.push({ id, user_id: 1, in_use: 0, ...body![0] });
				return Response.json(
					pingable
						? { message: 'Game server inserted successfully!', id }
						: { message: 'Game Server did not respond in time.' }
				);
			}
			case 'PUT /servers': {
				const { server_id, ...rest } = body![0];
				Object.assign(
					rows.find((r) => r.id === server_id)!,
					rest
				);
				return Response.json({ message: 'Game server updated successfully!' });
			}
			case 'DELETE /servers': {
				const row = rows.find((r) => r.id === body![0].server_id)!;
				if (row.in_use)
					return Response.json({ message: 'Please cancel the match.' }, { status: 403 });
				rows.splice(rows.indexOf(row), 1);
				return Response.json({ message: 'Game server deleted successfully!' });
			}
		}
		return Response.json({ message: 'not found' }, { status: 404 });
	}) as unknown as typeof fetch;
	const api = createG5Api({ baseUrl: 'http://g5', session: 's:x' }, { fetch: fetchFn });
	return { api, rows, bodies, matches, fetchFn };
}

/** No DNS in tests: names resolve through this table only. */
const DNS: Record<string, string[]> = {
	'10.0.0.5': ['10.0.0.5'],
	'10.0.0.6': ['10.0.0.6'],
	'bob.lan': ['10.0.0.6']
};
const resolve = async (host: string) => DNS[host] ?? [];

const valid = {
	name: 'Homelab',
	host: 'cs2.example.net',
	port: '27015',
	rcon: 'hunter2!',
	offer: 'on'
};

describe('forms', () => {
	it('accepts hostnames and IPs, defaults gotv to unset, reads the offer checkbox', () => {
		expect(registerForm.parse(valid)).toEqual({
			name: 'Homelab',
			host: 'cs2.example.net',
			port: 27015,
			gotvPort: undefined,
			rcon: 'hunter2!',
			offer: true
		});
		expect(registerForm.parse({ ...valid, host: '10.0.0.5', gotvPort: '27020' }).gotvPort).toBe(
			27020
		);
		expect(registerForm.parse({ ...valid, host: '2001:db8::1' }).host).toBe('2001:db8::1');
		expect(registerForm.parse({ ...valid, offer: undefined }).offer).toBe(false);
	});

	it.each([
		['host with a port', { host: '10.0.0.5:27015' }],
		['host with a scheme', { host: 'http://cs2.example.net' }],
		['port out of range', { port: '70000' }],
		['empty name', { name: '  ' }],
		['empty rcon', { rcon: '' }],
		['rcon with a space', { rcon: 'two words' }],
		['name longer than G5API stores', { name: 'n'.repeat(33) }],
		['host longer than G5API stores', { host: 'h'.repeat(33) }],
		['rcon longer than G5API stores', { rcon: 'r'.repeat(49) }]
	])('rejects %s', (_, patch) => {
		expect(registerForm.safeParse({ ...valid, ...patch }).success).toBe(false);
	});

	it('accepts the longest values G5API stores', () => {
		const longest = { name: 'n'.repeat(32), host: 'h'.repeat(32), rcon: 'r'.repeat(48) };
		expect(registerForm.parse({ ...valid, ...longest })).toMatchObject(longest);
	});

	it('editing: an empty RCON password means "keep the current one"', () => {
		expect(updateForm.parse({ ...valid, rcon: '' }).rcon).toBeUndefined();
	});
});

describe('servers', () => {
	it('registers as public, owned by the caller, and offers it to lobbies', async () => {
		const g5 = fakeG5();
		const input = registerForm.parse(valid);
		expect(await registerServer(db, g5.api, input, resolve)).toEqual({ id: 20, reachable: true });
		expect(g5.bodies.at(-1)).toEqual({
			key: 'POST /servers',
			body: [
				{
					display_name: 'Homelab',
					ip_string: 'cs2.example.net',
					port: 27015,
					rcon_password: 'hunter2!',
					public_server: 1
				}
			]
		});
		expect(await db.select().from(gameServers)).toMatchObject([
			{ g5ServerId: 20, displayName: 'Homelab', enabled: true }
		]);
	});

	it('finds the new id when G5API saved the server but RCON did not answer', async () => {
		const g5 = fakeG5({ pingable: false });
		const input = registerForm.parse({ ...valid, offer: undefined });
		expect(await registerServer(db, g5.api, input, resolve)).toEqual({ id: 20, reachable: false });
		// Not offered to lobbies; RNG only remembers its address.
		expect(
			(await db.select().from(gameServers)).map((r) => [r.g5ServerId, r.enabled, r.host, r.port])
		).toEqual([[20, false, 'cs2.example.net', 27015]]);
	});

	it('only the owner or a G5API super admin may manage a server', async () => {
		const g5 = fakeG5();
		expect(canManage({ user_id: 1 }, ME)).toBe(true);
		expect(canManage({ user_id: 2 }, ME)).toBe(false);
		expect(canManage({ user_id: 2 }, SUPER)).toBe(true);
		expect(await editableServer(g5.api, ME, 8)).toBe('forbidden');
		expect(await editableServer(g5.api, ME, 99)).toBe('not_found');
		expect(await editableServer(g5.api, ME, 5)).toEqual({
			id: 5,
			name: 'Mine',
			host: '10.0.0.5',
			port: 27015,
			gotvPort: null,
			public: true,
			inUse: false
		});
	});

	it('update keeps the RCON password when none is given, and renames it in RNG', async () => {
		const g5 = fakeG5();
		await setServerEnabled(db, { id: 5, name: 'Mine' }, true);
		await updateServer(
			db,
			g5.api,
			5,
			updateForm.parse({ ...valid, rcon: '', name: 'Renamed' }),
			resolve
		);
		const sent = (g5.bodies.at(-1)!.body as Record<string, unknown>[])[0];
		expect(sent).not.toHaveProperty('rcon_password');
		expect(sent).toMatchObject({ server_id: 5, display_name: 'Renamed', public_server: 1 });
		expect(await db.select().from(gameServers)).toMatchObject([
			{ g5ServerId: 5, displayName: 'Renamed', enabled: true }
		]);
	});

	it('delete removes it in G5API and RNG; a server in use is refused and kept', async () => {
		const g5 = fakeG5();
		await setServerEnabled(db, { id: 5, name: 'Mine' }, true);
		await setServerEnabled(db, { id: 8, name: 'Bob box' }, true);
		await deleteServer(db, g5.api, 5);
		await expect(deleteServer(db, g5.api, 8)).rejects.toThrow(/cancel the match/);
		expect((await db.select().from(gameServers)).map((s) => s.g5ServerId)).toEqual([8]);
		expect(g5.rows.map((r) => r.id)).toEqual([8]);
	});

	it('refuses a second registration of the same address, also on edit', async () => {
		const g5 = fakeG5();
		const again = registerForm.parse({ ...valid, host: '10.0.0.6', port: '27015' });
		await expect(registerServer(db, g5.api, again, resolve)).rejects.toThrow(
			'10.0.0.6:27015 is already registered as "Bob box" (#8).'
		);
		expect(g5.bodies.some((b) => b.key === 'POST /servers')).toBe(false);
		const dup = (host: string, port: number, except?: number) =>
			findDuplicate(db, g5.api, host, port, except, resolve).then((d) => d?.id ?? null);
		// A host name and the IP it resolves to are the same server; case doesn't matter.
		expect(await dup('BOB.lan', 27015)).toBe(8);
		expect(await dup('cs2.local', 27015)).toBeNull();
		// The server's own address isn't a duplicate of itself; another port is another server.
		expect(await dup('10.0.0.5', 27015, 5)).toBeNull();
		expect(await dup('10.0.0.5', 27016)).toBeNull();
		await expect(
			updateServer(
				db,
				g5.api,
				5,
				updateForm.parse({ name: 'Mine', host: '10.0.0.6', port: '27015' }),
				resolve
			)
		).rejects.toThrow(/already registered/);
		await updateServer(
			db,
			g5.api,
			5,
			updateForm.parse({ name: 'Mine', host: '10.0.0.5', port: '27015' }),
			resolve
		);
	});

	it("catches duplicates of other accounts' servers, whose address G5API hides", async () => {
		// As a non-admin, G5API shows Bob's server (#8) without its address.
		const g5 = fakeG5({ admin: false });
		const bobs = registerForm.parse({ ...valid, host: '10.0.0.6', port: '27015' });
		expect(await findDuplicate(db, g5.api, '10.0.0.6', 27015, undefined, resolve)).toBeNull();
		// Once RNG has seen its address (registered here, or listed by an admin), it's known.
		await adminServers(db, fakeG5().api, SUPER);
		await expect(registerServer(db, g5.api, bobs, resolve)).rejects.toThrow(
			/already registered as "Bob box" \(#8\)/
		);
		// A server registered through RNG is remembered at once.
		const mine = registerForm.parse({ ...valid, host: '10.0.0.9', port: '27015', offer: '' });
		expect((await registerServer(db, g5.api, mine, resolve)).id).toBe(20);
		g5.rows.find((r) => r.id === 20)!.user_id = 2; // e.g. handed to another owner
		await expect(registerServer(db, g5.api, mine, resolve)).rejects.toThrow(/#20/);
		// A recorded address doesn't block once G5API no longer has that server.
		g5.rows.splice(
			g5.rows.findIndex((r) => r.id === 20),
			1
		);
		expect(await findDuplicate(db, g5.api, '10.0.0.9', 27015, undefined, resolve)).toBeNull();
	});

	it("remove: deletes servers this account manages, refuses others'", async () => {
		const g5 = fakeG5({ admin: false });
		await setServerEnabled(db, { id: 5, name: 'Mine' }, true);
		await setServerEnabled(db, { id: 8, name: 'Bob box' }, true);
		await setServerEnabled(db, { id: 99, name: 'Gone' }, true);
		// Bob's server: G5API won't let us delete it, and RNG leaves it alone.
		await expect(removeServer(db, g5.api, ME, 8)).rejects.toThrow(/belongs to another/);
		expect(await removeServer(db, g5.api, ME, 99)).toBe('forgotten');
		expect(g5.rows.map((r) => r.id)).toEqual([5, 8]);
		expect(
			(await adminServers(db, g5.api, ME)).map((s) => [s.id, s.enabled, s.manageable])
		).toEqual([
			[5, true, true],
			[8, true, false]
		]);
		// Our own server is deleted in G5API and RNG, even though G5API's GET /servers doesn't say
		// we own it (non-admins get no owner id there).
		expect(await removeServer(db, g5.api, ME, 5)).toBe('deleted');
		expect(g5.rows.map((r) => r.id)).toEqual([8]);
		expect((await db.select().from(gameServers)).map((s) => s.g5ServerId)).toEqual([8]);
		// A super admin deletes anyone's; G5API's in-use refusal is caught before calling it.
		await expect(removeServer(db, fakeG5().api, SUPER, 8)).rejects.toThrow(/Free it first/);
		expect((await db.select().from(gameServers)).map((s) => s.g5ServerId)).toEqual([8]);
	});

	it('a non-admin owner can edit their own server and sees its address', async () => {
		const g5 = fakeG5({ admin: false });
		expect(await editableServer(g5.api, ME, 5)).toMatchObject({ host: '10.0.0.5', port: 27015 });
		expect(await editableServer(g5.api, ME, 8)).toBe('forbidden');
		const list = await adminServers(db, g5.api, ME);
		expect(list.find((s) => s.id === 5)).toMatchObject({
			manageable: true,
			address: '10.0.0.5:27015'
		});
	});

	it('free: cancels the open matches on a server stuck in use, and only those', async () => {
		const g5 = fakeG5();
		expect(await freeServer(g5.api, 8)).toEqual([40]);
		expect(g5.rows.find((r) => r.id === 8)!.in_use).toBe(0);
		expect(g5.bodies.filter((b) => b.key.endsWith('/cancel')).map((b) => b.key)).toEqual([
			'GET /matches/40/cancel'
		]);
		await expect(freeServer(g5.api, 8)).rejects.toThrow(/no open match/);
		expect(g5.matches.find((m) => m.id === 41)!.cancelled).toBe(0);
	});

	it('status: 408 and 412 are answers, not errors', async () => {
		expect(await fakeG5().api.serverStatus(5)).toMatchObject({ state: 'online' });
		expect(await fakeG5({ pingable: false }).api.serverStatus(5)).toEqual({
			state: 'offline',
			message: 'Server did not respond in 2500 ms.'
		});
	});

	it('admin list marks which servers the caller may manage, with their owner', async () => {
		const list = await adminServers(db, fakeG5().api, ME);
		expect(list.map((s) => [s.id, s.manageable, s.owner])).toEqual([
			[5, true, 'Me'],
			[8, false, 'Bob']
		]);
	});

	it('lobby list: enabled servers, in use while G5API has an open match on them, asked anonymously', async () => {
		await setServerEnabled(db, { id: 5, name: 'Mine' }, true);
		await setServerEnabled(db, { id: 8, name: 'Bob box' }, true);
		await setServerEnabled(db, { id: 3, name: 'Idle' }, true);
		await setServerEnabled(db, { id: 4, name: 'Off' }, false);
		const g5 = fakeG5();
		g5.matches.find((m) => m.id === 41)!.cancelled = 1;
		const cookies: (string | null)[] = [];
		const anon = createG5Api(
			{ baseUrl: 'http://g5', session: null },
			{
				fetch: ((req: Request) => {
					cookies.push(req.headers.get('cookie'));
					return g5.fetchFn(req);
				}) as typeof fetch
			}
		);
		expect(await lobbyServers(db, anon)).toEqual([
			{ id: 8, name: 'Bob box', state: 'in_use' },
			{ id: 3, name: 'Idle', state: 'free' },
			{ id: 5, name: 'Mine', state: 'free' }
		]);
		expect(cookies).toEqual([null]);
		expect(g5.bodies.map((b) => b.key)).toEqual(['GET /matches']);
		expect((await lobbyServers(db, null)).map((s) => s.state)).toEqual([
			'unknown',
			'unknown',
			'unknown'
		]);
	});
});
