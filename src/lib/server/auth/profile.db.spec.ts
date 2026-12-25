import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { TEST_DATABASE_URL, truncateAll } from '../../../../tests/support/test-db';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { syncProfile } from './profile';

const db = createDb(TEST_DATABASE_URL);
beforeEach(() => truncateAll(db.$client));
afterAll(() => db.$client.end());

const me = {
	steamId: '76561198000000001',
	personaName: 'Dylan',
	avatarUrl: 'https://avatars.test/l.jpg',
	isAdmin: false,
	g5Id: 7
};
const row = async () => (await db.select().from(users).where(eq(users.steamId, me.steamId)))[0];

describe('syncProfile', () => {
	it('creates the users row, without a login time', async () => {
		await syncProfile(db, me);
		expect(await row()).toMatchObject({
			personaName: 'Dylan',
			avatarUrl: me.avatarUrl,
			lastLoginAt: null
		});
	});

	it.each([{ personaName: 'Dyl' }, { avatarUrl: null }])('updates on a change: %o', async (c) => {
		await syncProfile(db, me);
		const before = await row();
		await syncProfile(db, { ...me, ...c });
		const after = await row();
		expect(after).toMatchObject(c);
		expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
	});

	it('writes nothing when the profile is unchanged, even while the row is locked', async () => {
		await syncProfile(db, me);
		const before = await row();
		await db.transaction(async (tx) => {
			await tx.select().from(users).where(eq(users.steamId, me.steamId)).for('update');
			await syncProfile(db, me);
		});
		expect(await row()).toEqual(before);
	});

	it('simultaneous first requests both succeed', async () => {
		await Promise.all(Array.from({ length: 5 }, () => syncProfile(db, me)));
		expect(await db.select().from(users)).toHaveLength(1);
	});
});
