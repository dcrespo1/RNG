import { z } from 'zod';

const summaries = z.object({
	response: z.object({
		players: z.array(
			z.object({
				steamid: z.string(),
				personaname: z.string(),
				avatarfull: z.string().optional()
			})
		)
	})
});

export type SteamProfile = { personaName: string; avatarUrl: string | null };

/**
 * Persona name and avatar from ISteamUser/GetPlayerSummaries. Returns null (and the caller
 * falls back to what it already has) when there is no key or Steam is unavailable: a profile
 * lookup must never block sign-in.
 */
export async function getPlayerSummary(
	steamId: string,
	apiKey: string | undefined,
	fetchFn: typeof fetch = fetch
): Promise<SteamProfile | null> {
	if (!apiKey) return null;
	const url = new URL('https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/');
	url.searchParams.set('key', apiKey);
	url.searchParams.set('steamids', steamId);
	try {
		const res = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const player = summaries
			.parse(await res.json())
			.response.players.find((p) => p.steamid === steamId);
		return player
			? { personaName: player.personaname, avatarUrl: player.avatarfull ?? null }
			: null;
	} catch (err) {
		console.warn(`GetPlayerSummaries failed for ${steamId}: ${(err as Error).message}`);
		return null;
	}
}
