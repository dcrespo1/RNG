import { defineEnvVars } from '@sveltejs/kit/env';
import { z } from 'zod';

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
	MAP_IMAGE_IMPORT: {
		description:
			'"on" (default) imports map screenshots/emblems from github.com/MurkyYT/cs2-map-icons at boot and when maps are added; "off" for offline/tests.',
		schema: z
			.enum(['on', 'off', ''])
			.optional()
			.transform((v) => v !== 'off')
	},
	TEST_PLAYERS: {
		description:
			'"on" lets lobby admins fill empty player slots with test players and act for them in the draft and veto, so one person can try a whole lobby. Default "off"; leave it off in production.',
		schema: z
			.enum(['on', 'off', ''])
			.optional()
			.transform((v) => v === 'on')
	},
	G5API_URL: {
		description:
			"G5API base URL as RNG's server reaches it, including its path prefix, e.g. https://localhost/api (or the mock, http://localhost:4010). Required: sign-in depends on it. RNG holds no G5API credentials: it forwards the acting member's own G5API session cookie.",
		schema: z.url({ protocol: /^https?$/ })
	},
	G5API_PUBLIC_URL: {
		description:
			'G5API base URL as browsers reach it, e.g. https://rng.example.com/api. Sign-in depends on it: browsers go here for Steam sign-in and sign-out. Must be on the same hostname as RNG so the G5API cookie reaches RNG. Defaults to G5API_URL.',
		schema: optionalString.pipe(z.url({ protocol: /^https?$/ }).optional())
	}
});
