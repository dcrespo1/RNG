import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

/** Builds a Drizzle client. Separate from index.ts so tests can point it at the test database. */
export function createDb(url: string) {
	const client = postgres(url, { onnotice: () => {} });
	return drizzle(client, { schema });
}

export type Db = ReturnType<typeof createDb>;
