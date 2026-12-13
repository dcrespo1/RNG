import { sql } from 'drizzle-orm';
import { DATABASE_URL } from '$app/env/private';
import { createDb } from './client';

export type { Db } from './client';

export const db = createDb(DATABASE_URL);

/** Round-trips a trivial query; throws if the database is unreachable. */
export async function pingDb(): Promise<void> {
	await db.execute(sql`select 1`);
}
