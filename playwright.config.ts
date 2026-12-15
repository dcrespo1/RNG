import { defineConfig } from '@playwright/test';
import { TEST_DATABASE_URL } from './tests/support/test-db.ts';

const PORT = 4173;
/**
 * The mock G5API: scripts/g5api-mock.ts (fake G5API Steam sign-in + session) in front of Prism,
 * which is generated from g5api/openapi.yaml and validates every request against the spec.
 */
const MOCK_PORT = 4011;
const PRISM_PORT = 4012;
const MOCK_NAME = 'rng-e2e-g5api-mock'; // also in tests/support/e2e-teardown.ts

export default defineConfig({
	testMatch: '**/*.e2e.{ts,js}',
	globalTeardown: './tests/support/e2e-teardown.ts',
	// Tests share one seeded database.
	workers: 1,
	use: { baseURL: `http://localhost:${PORT}` },
	webServer: [
		{
			// A leftover container from an interrupted run is removed first.
			command: `docker rm -f ${MOCK_NAME} >/dev/null 2>&1; docker run --rm --name ${MOCK_NAME} -p ${PRISM_PORT}:4010 -v "$PWD/g5api:/spec:ro" stoplight/prism:5 mock -h 0.0.0.0 -p 4010 --multiprocess=false /spec/openapi.yaml`,
			url: `http://localhost:${PRISM_PORT}/teams`,
			// The mock keeps no state, so a container left by a crashed run can be reused.
			reuseExistingServer: true,
			timeout: 120_000
		},
		{
			command: `node scripts/g5api-mock.ts`,
			url: `http://localhost:${MOCK_PORT}/isloggedin`,
			reuseExistingServer: false,
			env: {
				PORT: String(MOCK_PORT),
				UPSTREAM: `http://localhost:${PRISM_PORT}`,
				CLIENT_HOME: `http://localhost:${PORT}/g5api/connected`
			}
		},
		{
			// NODE_ENV=test only for the running server (it enables the Steam stub), not for the build.
			command: `node tests/support/prepare-e2e-db.ts && npm run build && NODE_ENV=test npm run preview -- --port ${PORT} --strictPort`,
			port: PORT,
			reuseExistingServer: false,
			env: {
				DATABASE_URL: TEST_DATABASE_URL,
				ADMIN_STEAM_IDS: '',
				MAP_IMAGE_IMPORT: 'off',
				G5API_URL: `http://localhost:${MOCK_PORT}`
			}
		}
	]
});
