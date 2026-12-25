import { describe, expect, it } from 'vitest';
import { createG5Api, G5ApiError, type G5Call } from './client';

const BASE = 'http://g5.test/api';

/** A fake G5API: answers every request with `respond` and records the credentials it got. */
function fakeG5(respond: () => Response) {
	const seen: { path: string; cookie: string | null; userApi: string | null }[] = [];
	const calls: G5Call[] = [];
	const fetchFn = (async (req: Request) => {
		seen.push({
			path: new URL(req.url).pathname,
			cookie: req.headers.get('cookie'),
			userApi: req.headers.get('user-api')
		});
		return respond();
	}) as unknown as typeof fetch;
	const makeApi = (session: string) =>
		createG5Api({ baseUrl: BASE, session }, { fetch: fetchFn, onCall: (c) => void calls.push(c) });
	return { seen, calls, makeApi };
}

const failure = (request: Promise<unknown>) =>
	request.then(
		() => {
			throw new Error('expected the request to fail');
		},
		(e: unknown) => e as G5ApiError
	);

const user = { id: 7, steam_id: '76561198000000001', name: 'Dylan', admin: 0, super_admin: 0 };

describe('G5API session forwarding', () => {
	it("sends the member's G5API cookie, URL-encoded, and no API key", async () => {
		const g5 = fakeG5(() => Response.json(user));
		await g5.makeApi('s:abc.d/e+f=').whoami();
		expect(g5.seen).toEqual([
			{ path: '/api/isloggedin', cookie: 'G5API=s%3Aabc.d%2Fe%2Bf%3D', userApi: null }
		]);
	});

	it('a redirect to login (expired session) asks the member to sign in again', async () => {
		const api = fakeG5(
			() => new Response('', { status: 302, headers: { location: '/auth/steam' } })
		).makeApi('x');
		const err = await failure(api.listAvailableServers());
		expect(err).toBeInstanceOf(G5ApiError);
		expect(err).toMatchObject({
			kind: 'auth',
			message: 'Your sign-in has expired. Sign in again, then retry.'
		});
	});

	it("a 403 is an ordinary failure that carries G5API's reason", async () => {
		const api = fakeG5(() =>
			Response.json({ message: 'This account is not allowed on this instance.' }, { status: 403 })
		).makeApi('x');
		const err = await failure(api.listAvailableServers());
		expect(err).toMatchObject({ kind: 'http', status: 403 });
		expect(err.message).toContain('This account is not allowed on this instance.');
	});
});

describe('whoami', () => {
	it('false (no session) is null, a user is returned', async () => {
		expect(
			await fakeG5(() => Response.json(false))
				.makeApi('x')
				.whoami()
		).toBeNull();
		expect(
			await fakeG5(() => Response.json(user))
				.makeApi('x')
				.whoami()
		).toMatchObject({ steam_id: user.steam_id });
	});

	const secret = 'TOP-SECRET-KEY';
	it.each([
		[
			'a body that is neither false nor a user',
			() => Response.json({ api_key: secret }),
			'bad_response'
		],
		['an error status', () => Response.json({ message: secret }, { status: 500 }), 'http'],
		[
			'a body that is not JSON',
			() => new Response(secret, { headers: { 'content-type': 'application/json' } }),
			'network'
		]
	])('%s is an error that quotes none of it, also in the log', async (_, respond, kind) => {
		const g5 = fakeG5(respond);
		const err = await failure(g5.makeApi('x').whoami());
		expect(err).toMatchObject({ kind });
		expect(g5.calls).toHaveLength(1);
		expect(g5.calls[0].error).toBe(err.message);
		expect(err.message).not.toContain('TOP');
	});
});
