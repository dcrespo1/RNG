import { z } from 'zod';

/** SteamID64 for an individual account. Always a string: these exceed Number.MAX_SAFE_INTEGER. */
export const steamId64 = z
	.string()
	.trim()
	.regex(/^7656119\d{10}$/, 'Not a SteamID64 (17 digits, starting 7656119)');

export type SteamId64 = z.infer<typeof steamId64>;
