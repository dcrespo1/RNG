// Captains' draft engine. Pure: (state, action) → new state | error. No DB access.
// State is rebuilt from lobby_members (captains, picks by pick_index) and the lobby row.

export type TeamNo = 1 | 2;
export type PickOrder = 'alternate' | 'snake';

export type DraftState = {
	teamSize: number;
	order: PickOrder;
	/** The team that picks first (decided by coin flip at draft start). */
	firstPick: TeamNo;
	captains: Record<TeamNo, string>;
	/** Players other than the captains, in lobby order. */
	pool: string[];
	/** Picks so far, in order. */
	picks: { team: TeamNo; steamId: string }[];
};

export type DraftError =
	'draft_complete' | 'not_captain' | 'not_your_turn' | 'not_in_pool' | 'already_picked';

export type StartError =
	'need_two_captains' | 'captain_not_player' | 'same_captain' | 'wrong_player_count';

const other = (t: TeamNo): TeamNo => (t === 1 ? 2 : 1);

/**
 * The team on the clock for each of the n picks.
 * alternate: F O F O …   snake: F O O F F O O F …
 */
export function pickSequence(order: PickOrder, n: number, first: TeamNo): TeamNo[] {
	return Array.from({ length: n }, (_, i) => {
		if (order === 'alternate') return i % 2 === 0 ? first : other(first);
		return Math.floor((i + 1) / 2) % 2 === 0 ? first : other(first);
	});
}

const totalPicks = (s: Pick<DraftState, 'teamSize'>) => s.teamSize * 2 - 2;

export function sequenceOf(s: DraftState): TeamNo[] {
	return pickSequence(s.order, totalPicks(s), s.firstPick);
}

/** The team whose captain must pick now, or null when the draft is over. */
export function onTheClock(s: DraftState): TeamNo | null {
	return sequenceOf(s)[s.picks.length] ?? null;
}

export function remaining(s: DraftState): string[] {
	const picked = new Set(s.picks.map((p) => p.steamId));
	return s.pool.filter((id) => !picked.has(id));
}

export const isComplete = (s: DraftState) => s.picks.length >= totalPicks(s);

/** Validates a draft start. `players` are the lobby's player-role members. */
export function checkStart(
	teamSize: number,
	players: string[],
	captains: string[]
): StartError | null {
	if (players.length !== teamSize * 2) return 'wrong_player_count';
	if (captains.length !== 2) return 'need_two_captains';
	if (captains[0] === captains[1]) return 'same_captain';
	if (!captains.every((c) => players.includes(c))) return 'captain_not_player';
	return null;
}

/**
 * Applies one pick by `actor`. When a pick leaves exactly one player, that last player is assigned
 * automatically (there is no choice to make), so a returned state may contain two new picks.
 */
export function applyPick(
	s: DraftState,
	actor: string,
	target: string
): { state: DraftState } | { error: DraftError } {
	const team = onTheClock(s);
	if (team === null) return { error: 'draft_complete' };
	const actorTeam = s.captains[1] === actor ? 1 : s.captains[2] === actor ? 2 : null;
	if (actorTeam === null) return { error: 'not_captain' };
	if (actorTeam !== team) return { error: 'not_your_turn' };
	if (!s.pool.includes(target)) return { error: 'not_in_pool' };
	if (s.picks.some((p) => p.steamId === target)) return { error: 'already_picked' };

	let next: DraftState = { ...s, picks: [...s.picks, { team, steamId: target }] };
	const left = remaining(next);
	const lastTeam = onTheClock(next);
	if (left.length === 1 && lastTeam !== null) {
		next = { ...next, picks: [...next.picks, { team: lastTeam, steamId: left[0] }] };
	}
	return { state: next };
}

/** Final rosters (captain first, then picks in order). */
export function rosters(s: DraftState): Record<TeamNo, string[]> {
	const r: Record<TeamNo, string[]> = { 1: [s.captains[1]], 2: [s.captains[2]] };
	for (const p of s.picks) r[p.team].push(p.steamId);
	return r;
}
