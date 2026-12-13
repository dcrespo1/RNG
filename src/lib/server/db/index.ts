import { drizzle } from 'drizzle-orm/postgres-js';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from './schema';
import { DATABASE_URL } from '$app/env/private';

const client = postgres(DATABASE_URL);

export const db = drizzle(client, { schema });

/** Round-trips a trivial query; throws if the database is unreachable. */
export async function pingDb(): Promise<void> {
	await db.execute(sql`select 1`);
}
