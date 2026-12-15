import { describe, expect, it } from 'vitest';
import { createG5Api, G5ApiError } from './client';
import { checkConnection, connectionView } from './connection';

const ME = '76561198000000001';
const OTHER = '76561198000000002';
const BASE = 'http://g5.test/api';

/** A fake G5API: answers /isloggedin with `body` and records the Cookie header it got. */
function fakeG5(respond: () => Response | Promise<Response>) {
	const seen: { path: string; cookie: string | null; userApi: string | null }[] = [];
	const fetchFn = (async (req: Request) => {
		seen.push({
			path: new URL(req.url).pathname,
			cookie: req.headers.get('cookie'),
			userApi: req.headers.get('user-api')
		});
		return respond();
	}) as unknown as typeof fetch;
	const makeApi = (session: string) => createG5Api({ baseUrl: BASE, session }, { fetch: fetchFn });
	return { seen, makeApi };
}

const user = (steam_id: string) => ({ id: 7, steam_id, name: 'Dylan', admin: 0, super_admin: 0 });

describe('G5API session forwarding', () => {
	it("sends the member's G5API cookie, URL-encoded, and no API key", async () => {
		const g5 = fakeG5(() => Response.json(user(ME)));
		await g5.makeApi('s:abc.d/e+f=').whoami();
		expect(g5.seen).toEqual([
			{ path: '/api/isloggedin', cookie: 'G5API=s%3Aabc.d%2Fe%2Bf%3D', userApi: null }
		]);
	});

	it('whoami: false (no session) is null, a user is returned', async () => {
		expect(
			await fakeG5(() => Response.json(false))
				.makeApi('x')
				.whoami()
		).toBeNull();
		expect(
			await fakeG5(() => Response.json(user(ME)))
				.makeApi('x')
				.whoami()
		).toMatchObject({
			steam_id: ME
		});
	});

	it('whoami: a body that is neither false nor a user is an error', async () => {
		const api = fakeG5(() => Response.json({ hello: 1 })).makeApi('x');
		await expect(api.whoami()).rejects.toMatchObject({ kind: 'bad_response' });
	});

	it('a redirect to login (expired session) asks the member to connect again', async () => {
		const api = fakeG5(
			() => new Response('', { status: 302, headers: { location: '/auth/steam' } })
		).makeApi('x');
		const err: unknown = await api.listAvailableServers().then(
			() => null,
			(e: unknown) => e
		);
		expect(err).toBeInstanceOf(G5ApiError);
		expect(err).toMatchObject({ kind: 'auth' });
		expect((err as G5ApiError).message).toContain('Connect to G5API again');
	});
});

describe('checkConnection', () => {
	it('no cookie: disconnected, without calling G5API', async () => {
		const g5 = fakeG5(() => Response.json(user(ME)));
		expect(await checkConnection(g5.makeApi, undefined, ME)).toEqual({ status: 'disconnected' });
		expect(g5.seen).toHaveLength(0);
	});

	it('an expired or unknown session: disconnected', async () => {
		const g5 = fakeG5(() => Response.json(false));
		expect((await checkConnection(g5.makeApi, 'old', ME)).status).toBe('disconnected');
	});

	it("a session for the member's own SteamID64: connected", async () => {
		const g5 = fakeG5(() => Response.json(user(ME)));
		const conn = await checkConnection(g5.makeApi, 'sess', ME);
		expect(conn).toMatchObject({ status: 'connected', session: 'sess' });
		expect(connectionView(conn)).toEqual({ status: 'connected', g5Name: 'Dylan', message: null });
	});

	it("someone else's G5API session is refused (mismatch)", async () => {
		const g5 = fakeG5(() => Response.json(user(OTHER)));
		const conn = await checkConnection(g5.makeApi, 'sess', ME);
		expect(conn.status).toBe('mismatch');
		// The view never carries the session.
		expect(JSON.stringify(connectionView(conn))).not.toContain('sess');
	});

	it('G5API down: unreachable with the reason', async () => {
		const g5 = fakeG5(() => {
			throw new TypeError('fetch failed');
		});
		const conn = await checkConnection(g5.makeApi, 'sess', ME);
		expect(conn).toMatchObject({ status: 'unreachable' });
		expect(connectionView(conn).message).toContain('unreachable');
	});

	it('unconfigured (no G5API_URL): unconfigured', async () => {
		expect((await checkConnection(() => null, 'sess', ME)).status).toBe('unconfigured');
	});
});
