import { defineEnvVars } from '@sveltejs/kit/env';
import { z } from 'zod';
import { steamId64 } from './lib/server/steam-id';

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Postgres connection string, e.g. postgres://pug:pug@localhost:5432/pugmonkey',
		schema: z.url({ protocol: /^postgres(ql)?$/ })
	},
	STEAM_API_KEY: {
		description:
			'Steam Web API key (https://steamcommunity.com/dev/apikey), used for persona names and avatars. Optional: without it, users show as their SteamID64.',
		// Empty (e.g. `STEAM_API_KEY=` in compose) means unset.
		schema: z
			.string()
			.trim()
			.optional()
			.transform((v) => v || undefined)
	},
	ADMIN_STEAM_IDS: {
		description:
			'Comma-separated SteamID64s seeded as site admins when the allow-list is empty (first boot).',
		schema: z
			.string()
			.optional()
			.transform((v) =>
				(v ?? '')
					.split(',')
					.map((s) => s.trim())
					.filter(Boolean)
			)
			.pipe(z.array(steamId64))
	},
	MAP_IMAGE_IMPORT: {
		description:
			'"on" (default) imports map screenshots/emblems from github.com/MurkyYT/cs2-map-icons at boot and when maps are added; "off" for offline/tests.',
		schema: z
			.enum(['on', 'off', ''])
			.optional()
			.transform((v) => v !== 'off')
	},
	NODE_ENV: {
		description: 'Runtime mode. "test" enables the test-only Steam sign-in stub.',
		schema: z.string().optional()
	}
});
