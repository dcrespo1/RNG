import { defineConfig } from '@playwright/test';
import { TEST_DATABASE_URL } from './tests/support/test-db.ts';

const PORT = 4173;

export default defineConfig({
	testMatch: '**/*.e2e.{ts,js}',
	// Tests share one seeded database.
	workers: 1,
	use: { baseURL: `http://localhost:${PORT}` },
	webServer: {
		// NODE_ENV=test only for the running server (it enables the Steam stub), not for the build.
		command: `node tests/support/prepare-e2e-db.ts && npm run build && NODE_ENV=test npm run preview -- --port ${PORT} --strictPort`,
		port: PORT,
		reuseExistingServer: false,
		env: { DATABASE_URL: TEST_DATABASE_URL, ADMIN_STEAM_IDS: '', MAP_IMAGE_IMPORT: 'off' }
	}
});
