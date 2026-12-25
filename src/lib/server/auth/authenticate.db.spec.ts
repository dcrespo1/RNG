import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { authenticate } from './authenticate';
import { fakeG5, g5User } from './fake-g5';

const db = createDb(TEST_DATABASE_URL);
beforeEach(() => truncateAll(db.$client));
afterAll(() => db.$client.end());

function cookieJar(values: Record<string, string>) {
	const deleted: object[] = [];
	return {
		deleted,
		get: (name: string) => values[name],
		delete: (name: string, opts?: object) => {
			deleted.push({ name, ...opts });
		}
	};
}

const URL_HTTP = new URL('http://rng.test/lobby/ABCDEF');
const ANONYMOUS = { user: null, g5Session: null, g5Unreachable: false };

describe('authenticate', () => {
	it('no G5API cookie: anonymous, without calling G5API', async () => {
		const g5 = fakeG5(() => Response.json(g5User()));
		expect(await authenticate(db, g5.makeApi, cookieJar({}), URL_HTTP)).toEqual(ANONYMOUS);
		expect(g5.seen).toHaveLength(0);
	});

	it('the health check never calls G5API', async () => {
		const g5 = fakeG5(() => Response.json(g5User()));
		const jar = cookieJar({ G5API: 'sess' });
		const url = new URL('http://rng.test/healthz');
		expect(await authenticate(db, g5.makeApi, jar, url)).toEqual(ANONYMOUS);
		expect(g5.seen).toHaveLength(0);
	});

	it('a G5API session signs the member in and stores their profile', async () => {
		const g5 = fakeG5(() => Response.json(g5User()));
		const res = await authenticate(db, g5.makeApi, cookieJar({ G5API: 'sess' }), URL_HTTP);
		expect(res).toMatchObject({
			user: { steamId: '76561198000000001', g5Id: 7 },
			g5Session: 'sess',
			g5Unreachable: false
		});
		expect(g5.seen).toEqual([{ path: '/api/isloggedin', cookie: 'G5API=sess' }]);
		const [row] = await db.select().from(users).where(eq(users.steamId, '76561198000000001'));
		expect(row).toMatchObject({ personaName: 'Dylan', lastLoginAt: null });
	});

	it.each([
		['http://rng.test/', false],
		['https://rng.test/', true]
	])('no session or no longer allowed (%s): anonymous, cookie dropped', async (address, secure) => {
		const g5 = fakeG5(() => Response.json(false));
		const jar = cookieJar({ G5API: 'old' });
		expect(await authenticate(db, g5.makeApi, jar, new URL(address))).toEqual(ANONYMOUS);
		expect(jar.deleted).toEqual([{ name: 'G5API', path: '/', secure }]);
	});

	it('G5API unreachable: flagged, the cookie kept, and a warning without credentials', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const g5 = fakeG5(() => Response.json({ message: 'TOP-SECRET-KEY' }, { status: 500 }));
		const jar = cookieJar({ G5API: 'sess-secret' });
		expect(await authenticate(db, g5.makeApi, jar, URL_HTTP)).toEqual({
			...ANONYMOUS,
			g5Unreachable: true
		});
		expect(jar.deleted).toEqual([]);
		expect(warn.mock.calls).toEqual([['G5API session check failed: HTTP 500']]);
		warn.mockRestore();
	});
});
