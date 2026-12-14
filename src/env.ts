import { defineEnvVars } from '@sveltejs/kit/env';
import { z } from 'zod';
import { steamId64 } from './lib/server/steam-id';

/** Compose passes `VAR=` as an empty string: treat it as unset. */
const optionalString = z
	.string()
	.trim()
	.optional()
	.transform((v) => v || undefined);

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Postgres connection string, e.g. postgres://pug:pug@localhost:5432/rng',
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
	G5API_URL: {
		description:
			'G5API base URL including its path prefix, e.g. https://localhost/api (or http://localhost:4010 for the mock). Unset: launching is disabled.',
		schema: optionalString.pipe(z.url({ protocol: /^https?$/ }).optional())
	},
	G5API_USER_ID: {
		description:
			'G5API user id of the dedicated service account (the part before ":" in user-api).',
		schema: optionalString.pipe(z.string().regex(/^\d+$/).optional())
	},
	G5API_API_KEY: {
		description: "The service account's G5API key (PUT /users with new_api: true). Secret.",
		schema: optionalString
	},
	G5V_URL: {
		description:
			'G5V front end base URL, for "view match" links, e.g. https://localhost. Optional.',
		schema: optionalString.pipe(z.url({ protocol: /^https?$/ }).optional())
	},
	NODE_ENV: {
		description: 'Runtime mode. "test" enables the test-only Steam sign-in stub.',
		schema: z.string().optional()
	}
});
