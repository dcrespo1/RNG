// Service tests against a real Postgres (the compose DB, database rng_test).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/client';
import { sessions, users } from '../db/schema';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import {
	addAllowed,
	isAllowed,
	listAllowed,
	removeAllowed,
	seedAdminsIfEmpty,
	updateAllowed
} from './allowlist';
import { completeLogin } from './login';
import { SESSION_TTL_MS, hashToken, validateSession } from './sessions';

const db = createDb(TEST_DATABASE_URL);
const ADMIN = '76561198000000001';
const MEMBER = '76561198000000002';
const STRANGER = '76561198000000099';

beforeEach(async () => {
	await truncateAll(db.$client);
	await addAllowed(db, { steamId: ADMIN, isAdmin: true });
	await addAllowed(db, { steamId: MEMBER });
});
afterAll(() => db.$client.end());

describe('completeLogin', () => {
	it('creates a session for an allow-listed user and stores only the token hash', async () => {
		const s = await completeLogin(db, MEMBER, { personaName: 'Bob', avatarUrl: null });
		expect(s).not.toBeNull();
		const rows = await db.select().from(sessions);
		expect(rows).toHaveLength(1);
		expect(rows[0].id).toBe(hashToken(s!.token));
		expect(rows[0].id).not.toBe(s!.token);
	});

	it('refuses a SteamID64 that is not on the list and writes nothing', async () => {
		expect(await completeLogin(db, STRANGER, { personaName: 'Eve', avatarUrl: null })).toBeNull();
		expect(await db.select().from(sessions)).toHaveLength(0);
		expect(await db.select().from(users)).toHaveLength(0);
	});

	it('keeps the cached profile when no fresh one is available', async () => {
		await completeLogin(db, MEMBER, { personaName: 'Bob', avatarUrl: 'https://a/b.jpg' });
		await completeLogin(db, MEMBER, null);
		const [u] = await db.select().from(users).where(eq(users.steamId, MEMBER));
		expect(u).toMatchObject({ personaName: 'Bob', avatarUrl: 'https://a/b.jpg' });
	});
});

describe('validateSession', () => {
	it('resolves the user with their admin flag', async () => {
		const s = await completeLogin(db, ADMIN, { personaName: 'Alice', avatarUrl: null });
		const res = await validateSession(db, s!.token);
		expect(res?.user).toEqual({
			steamId: ADMIN,
			personaName: 'Alice',
			avatarUrl: null,
			isAdmin: true
		});
		expect(res?.renewedUntil).toBeNull();
	});

	it('rejects unknown and expired tokens', async () => {
		expect(await validateSession(db, 'not-a-token')).toBeNull();
		const start = new Date('2026-01-01T00:00:00Z');
		const s = await completeLogin(db, MEMBER, null, start);
		const later = new Date(start.getTime() + SESSION_TTL_MS + 1000);
		expect(await validateSession(db, s!.token, later)).toBeNull();
		expect(await db.select().from(sessions)).toHaveLength(0);
	});

	it('slides the expiry forward once the session is past half its life', async () => {
		const start = new Date('2026-01-01T00:00:00Z');
		const s = await completeLogin(db, MEMBER, null, start);
		const day20 = new Date(start.getTime() + 20 * 24 * 3600 * 1000);
		const res = await validateSession(db, s!.token, day20);
		expect(res?.renewedUntil?.getTime()).toBe(day20.getTime() + SESSION_TTL_MS);
	});

	it('ends the session on the next request after removal from the allow-list', async () => {
		const s = await completeLogin(db, MEMBER, null);
		expect(await validateSession(db, s!.token)).not.toBeNull();
		expect(await removeAllowed(db, MEMBER, ADMIN)).toEqual({ ok: true });
		expect(await validateSession(db, s!.token)).toBeNull();
		expect(await db.select().from(sessions)).toHaveLength(0);
	});
});

describe('allow-list', () => {
	it('rejects duplicates, self-removal and removing the last admin', async () => {
		expect(await addAllowed(db, { steamId: MEMBER })).toEqual({
			ok: false,
			error: 'already_listed'
		});
		expect(await removeAllowed(db, ADMIN, ADMIN)).toEqual({ ok: false, error: 'self' });
		expect(await removeAllowed(db, ADMIN, MEMBER)).toEqual({ ok: false, error: 'last_admin' });
		expect(await removeAllowed(db, STRANGER, ADMIN)).toEqual({ ok: false, error: 'not_listed' });
		expect(await isAllowed(db, ADMIN)).toBe(true);
	});

	it('edits note and admin flag in place; admin status applies to live sessions', async () => {
		const token = (await completeLogin(db, MEMBER, null))!.token;
		expect(
			await updateAllowed(db, MEMBER, { steamId: MEMBER, note: ' Carl ', isAdmin: true }, ADMIN)
		).toEqual({ ok: true });
		expect((await validateSession(db, token))?.user.isAdmin).toBe(true);
		const row = (await listAllowed(db)).find((e) => e.steamId === MEMBER)!;
		expect(row).toMatchObject({ note: 'Carl', isAdmin: true });
		expect(
			await updateAllowed(db, MEMBER, { steamId: MEMBER, note: '', isAdmin: false }, ADMIN)
		).toEqual({ ok: true });
		expect((await validateSession(db, token))?.user.isAdmin).toBe(false);
		expect((await listAllowed(db)).find((e) => e.steamId === MEMBER)!.note).toBeNull();
	});

	it('changing the SteamID64 moves the entry and signs the old account out', async () => {
		const token = (await completeLogin(db, MEMBER, null))!.token;
		expect(
			await updateAllowed(db, MEMBER, { steamId: STRANGER, note: 'new', isAdmin: false }, ADMIN)
		).toEqual({ ok: true });
		expect(await isAllowed(db, MEMBER)).toBe(false);
		expect(await isAllowed(db, STRANGER)).toBe(true);
		expect(await validateSession(db, token)).toBeNull();
	});

	it('edits: no duplicates, no locking yourself or the site out', async () => {
		const edit = (steamId: string, isAdmin: boolean, target = MEMBER, actor = ADMIN) =>
			updateAllowed(db, target, { steamId, isAdmin }, actor);
		expect(await edit(ADMIN, false)).toEqual({ ok: false, error: 'already_listed' });
		expect(await edit(MEMBER, false, STRANGER)).toEqual({ ok: false, error: 'not_listed' });
		expect(await edit(STRANGER, true, ADMIN)).toEqual({ ok: false, error: 'self' });
		expect(await edit(ADMIN, false, ADMIN)).toEqual({ ok: false, error: 'self' });
		expect(await edit(ADMIN, false, ADMIN, MEMBER)).toEqual({ ok: false, error: 'last_admin' });
		// The acting admin may still edit their own note.
		expect(
			await updateAllowed(db, ADMIN, { steamId: ADMIN, note: 'me', isAdmin: true }, ADMIN)
		).toEqual({ ok: true });
		// With a second admin, the first can be demoted by the other.
		expect(await edit(MEMBER, true)).toEqual({ ok: true });
		expect(await edit(ADMIN, false, ADMIN, MEMBER)).toEqual({ ok: true });
	});

	it('seeds admins only when the list is empty', async () => {
		expect(await seedAdminsIfEmpty(db, [STRANGER])).toBe(0);
		await truncateAll(db.$client);
		expect(await seedAdminsIfEmpty(db, [STRANGER])).toBe(1);
		expect(await isAllowed(db, STRANGER)).toBe(true);
	});
});
