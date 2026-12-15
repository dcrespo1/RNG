// Test players: placeholder members that let one person click through a whole lobby (shuffle or
// draft, veto, launch). Shared by server and browser.
//
// Their SteamID64s sit below 76561197960265728, the first individual Steam account, so they can
// never belong to a real account or come back from a Steam sign-in. They still match the SteamID64
// format (and G5API takes them as-is), so the rest of RNG treats them like anyone else.

const BASE = 76561190000000000n;
/** At most this many test players exist (enough for several full 5v5 lobbies at once). */
export const TEST_PLAYER_MAX = 50;

export const testPlayerId = (n: number) => (BASE + BigInt(n)).toString();

export function isTestPlayer(steamId: string): boolean {
	if (!/^\d{17}$/.test(steamId)) return false;
	const n = BigInt(steamId) - BASE;
	return n >= 1n && n <= BigInt(TEST_PLAYER_MAX);
}

export const testPlayerName = (n: number) => `Test player ${n}`;
