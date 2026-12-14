// Builds the G5API client from env. Routes use this; services take a G5Api argument, so tests can
// hand them a client backed by a fake fetch.
import { G5API_API_KEY, G5API_URL, G5API_USER_ID, G5V_URL } from '$app/env/private';
import { createG5Api, type G5Api, type G5ApiOptions } from './client';

export { G5ApiError, type G5Api, type G5Call, type G5Server } from './client';

export const g5apiConfigured = () => !!(G5API_URL && G5API_USER_ID && G5API_API_KEY);

/** The service-account client, or null when G5API isn't configured. */
export function g5api(opts: G5ApiOptions = {}): G5Api | null {
	if (!G5API_URL || !G5API_USER_ID || !G5API_API_KEY) return null;
	return createG5Api({ baseUrl: G5API_URL, userId: G5API_USER_ID, apiKey: G5API_API_KEY }, opts);
}

/** A link to the match in G5V, when G5V_URL is set. */
export const g5vMatchUrl = (matchId: number) =>
	G5V_URL ? `${G5V_URL.replace(/\/+$/, '')}/match/${matchId}` : null;
