// Shared by Vitest (service tests) and Playwright (E2E): a separate database next to the dev one,
// so tests never touch dev data. Created on demand and migrated from the committed drizzle/ SQL.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

export const TEST_DATABASE_URL =
	process.env.TEST_DATABASE_URL ?? 'postgres://pug:pug@localhost:5432/pugmonkey_test';

export async function prepareTestDb(url = TEST_DATABASE_URL) {
	const target = new URL(url);
	const name = target.pathname.slice(1);
	if (!/^[a-z0-9_]+$/.test(name) || !name.endsWith('_test')) {
		throw new Error(`Refusing to use "${name}" as a test database: its name must end in _test`);
	}

	const admin = new URL(url);
	admin.pathname = '/postgres';
	const adminClient = postgres(admin.href, { max: 1, onnotice: () => {} });
	try {
		const [exists] = await adminClient`select 1 from pg_database where datname = ${name}`;
		if (!exists) await adminClient.unsafe(`create database "${name}"`);
	} catch (err) {
		throw new Error(
			`Test database unavailable at ${admin.host} (is Postgres up? try \`task db:up\`): ${(err as Error).message}`,
			{ cause: err }
		);
	} finally {
		await adminClient.end();
	}

	const client = postgres(url, { max: 1, onnotice: () => {} });
	try {
		await migrate(drizzle(client), { migrationsFolder: './drizzle' });
	} finally {
		await client.end();
	}
}

/** Empties every app table (keeps the migrations journal). */
export async function truncateAll(client: postgres.Sql) {
	const tables = await client<{ tablename: string }[]>`
		select tablename from pg_tables where schemaname = 'public'`;
	if (tables.length) {
		await client.unsafe(
			`truncate ${tables.map((t) => `"${t.tablename}"`).join(', ')} restart identity cascade`
		);
	}
}
