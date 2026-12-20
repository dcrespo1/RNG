// Runs (with Node's built-in type stripping) before the Playwright web server starts:
// creates + migrates the test database, empties it, and seeds the E2E accounts.
import postgres from 'postgres';
import { E2E } from './e2e-fixtures.ts';
import { prepareTestDb, TEST_DATABASE_URL, truncateAll } from './test-db.ts';
import { SEED_MAPS } from '../../src/lib/server/maps/seed.ts';

/** E2E vetoes run on real 10 s steps: keep the Wingman pool at 4 maps (3 steps). */
const E2E_WINGMAN = ['de_inferno', 'de_nuke', 'de_vertigo', 'de_overpass'];

await prepareTestDb();
const sql = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => {} });
try {
	await truncateAll(sql);
	await sql`insert into allowed_users (steam_id, is_admin, note) values
		(${E2E.admin.steamId}, true, 'e2e admin'),
		(${E2E.member.steamId}, false, 'e2e member'),
		(${E2E.carl.steamId}, false, 'e2e'),
		(${E2E.dana.steamId}, false, 'e2e'),
		(${E2E.erin.steamId}, false, 'e2e'),
		(${E2E.frank.steamId}, false, 'e2e')`;
	// The app's boot seed skips a non-empty table, so this pool is the one E2E sees.
	for (const [i, m] of SEED_MAPS.entries()) {
		await sql`insert into maps (name, display_name, active, wingman, sort_order) values
			(${m.name}, ${m.displayName}, ${m.active}, ${E2E_WINGMAN.includes(m.name)}, ${i})`;
	}
} finally {
	await sql.end();
}
console.log('e2e database ready');
