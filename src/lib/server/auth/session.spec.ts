import { describe, expect, it } from 'vitest';
import { fakeG5, g5User } from './fake-g5';
import { checkSession } from './session';

const check = (respond: () => Response) => checkSession(fakeG5(respond).makeApi('sess'));
const body = (b: Record<string, unknown> | false) => () => Response.json(b);

describe('checkSession', () => {
	it('a G5API user is signed in', async () => {
		expect(await check(body(g5User()))).toEqual({
			status: 'signed_in',
			user: {
				steamId: '76561198000000001',
				personaName: 'Dylan',
				avatarUrl: 'https://avatars.test/l.jpg',
				isAdmin: false,
				g5Id: 7
			}
		});
	});

	it('falls back to the SteamID64 for the name and to no avatar', async () => {
		const res = await check(body(g5User({ name: '', large_image: undefined })));
		expect(res).toMatchObject({
			status: 'signed_in',
			user: { personaName: '76561198000000001', avatarUrl: null }
		});
	});

	it("never carries the user's API key", async () => {
		expect(JSON.stringify(await check(body(g5User())))).not.toContain('TOP-SECRET-KEY');
	});

	it.each([1, true])('super_admin %s is a site admin', async (super_admin) => {
		expect(await check(body(g5User({ super_admin })))).toMatchObject({ user: { isAdmin: true } });
	});

	it.each([0, false, undefined])('super_admin %s is not, even as admin', async (super_admin) => {
		expect(await check(body(g5User({ admin: 1, super_admin })))).toMatchObject({
			user: { isAdmin: false }
		});
	});

	it('false (no session, or not on the allowlist) is anonymous', async () => {
		expect(await check(body(false))).toEqual({ status: 'anonymous' });
	});

	it.each([
		[
			'a network failure',
			() => {
				throw new TypeError('fetch failed');
			}
		],
		['a 500', () => Response.json({ api_key: 'TOP-SECRET-KEY' }, { status: 500 })],
		['a redirect', () => new Response('', { status: 302, headers: { location: '/auth/steam' } })],
		['a body that is not a user', body({ api_key: 'TOP-SECRET-KEY' })],
		['a body that is not JSON', () => new Response('<html>')],
		['a user without an id', body(g5User({ id: undefined }))],
		['a user with a non-numeric id', body(g5User({ id: '7' }))],
		['a user with an invalid SteamID64', body(g5User({ steam_id: '123' }))]
	])('%s is unreachable, with a reason free of secrets', async (_, respond) => {
		const res = await check(respond);
		expect(res.status).toBe('unreachable');
		expect(JSON.stringify(res)).not.toContain('TOP-SECRET-KEY');
	});
});
