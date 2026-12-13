import { defineEnvVars } from '@sveltejs/kit/env';
import { z } from 'zod';

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Postgres connection string, e.g. postgres://pug:pug@localhost:5432/pugmonkey',
		schema: z.url({ protocol: /^postgres(ql)?$/ })
	}
});
