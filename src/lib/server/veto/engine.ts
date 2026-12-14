// Map veto engine. Pure: (state, action) → new state | error. No DB, no clock; randomness is
// injected. The sequence is data ({team, action} steps), so new formats need no code changes.
import { cryptoRng, type Rng } from '../draft/random';

/** Team A is the coin-flip winner (the "higher seed" role); the service maps A/B to teams 1/2. */
export type VetoTeam = 'A' | 'B';
export type StepAction = 'ban' | 'pick' | 'side';
export type StepDef = { team: VetoTeam; action: StepAction };
export type ChosenSide = 'ct' | 't';

const A = (action: StepAction): StepDef => ({ team: 'A', action });
const B = (action: StepAction): StepDef => ({ team: 'B', action });

/** BO3, 7-map pool, the standard pro order. The last map left is the decider (knife). */
export const BO3_7: readonly StepDef[] = [
	A('ban'),
	B('ban'),
	A('pick'),
	B('side'), // Team B chooses its starting side on map 1
	B('pick'),
	A('side'), // Team A chooses its starting side on map 2
	A('ban'),
	B('ban')
];

/** BO1, 7-map pool, the current Major order: A bans 2, B bans 3, A bans 1. */
export const BO1_7: readonly StepDef[] = [
	A('ban'),
	A('ban'),
	B('ban'),
	B('ban'),
	B('ban'),
	A('ban')
];

/** Wingman: teams alternate bans until one map is left. Works for any pool of 2+ maps. */
export const alternatingBans = (poolSize: number): StepDef[] =>
	Array.from({ length: Math.max(0, poolSize - 1) }, (_, i) => (i % 2 === 0 ? A('ban') : B('ban')));

export type SequenceError = 'veto_pool_size' | 'veto_wingman_bo1';

export function sequenceFor(
	series: 'bo1' | 'bo3',
	wingman: boolean,
	poolSize: number
): { sequence: StepDef[] } | { error: SequenceError } {
	if (wingman) {
		if (series !== 'bo1') return { error: 'veto_wingman_bo1' };
		if (poolSize < 2) return { error: 'veto_pool_size' };
		return { sequence: alternatingBans(poolSize) };
	}
	if (poolSize !== 7) return { error: 'veto_pool_size' };
	return { sequence: [...(series === 'bo3' ? BO3_7 : BO1_7)] };
}

/** One line of the append-only log. `side` steps name the map they set the side on. */
export type Entry =
	| { action: 'ban' | 'pick'; team: VetoTeam; mapId: number }
	| { action: 'side'; team: VetoTeam; mapId: number; side: ChosenSide }
	| { action: 'decider'; mapId: number };

export type VetoState = {
	sequence: readonly StepDef[];
	/** The maps in play, fixed when the veto starts. */
	pool: readonly number[];
	log: readonly Entry[];
};

export type Choice = { mapId: number } | { side: ChosenSide };

export type VetoError =
	'veto_done' | 'not_your_turn' | 'need_map' | 'need_side' | 'map_unavailable';

export type Current = {
	/** Index into `sequence` (= index of the log entry it will produce). */
	idx: number;
	team: VetoTeam;
	action: StepAction;
	/** For a side step: the map the side is for. */
	mapId: number | null;
};

const lastPick = (log: readonly Entry[]) => [...log].reverse().find((e) => e.action === 'pick');

export function remaining(state: VetoState): number[] {
	const used = new Set(state.log.filter((e) => e.action !== 'side').map((e) => e.mapId));
	return state.pool.filter((id) => !used.has(id));
}

export function current(state: VetoState): Current | null {
	const idx = state.log.filter((e) => e.action !== 'decider').length;
	const step = state.sequence[idx];
	if (!step) return null;
	return {
		idx,
		team: step.team,
		action: step.action,
		mapId: step.action === 'side' ? (lastPick(state.log)?.mapId ?? null) : null
	};
}

export const isDone = (state: VetoState) => state.log.some((e) => e.action === 'decider');

export function validChoices(state: VetoState): Choice[] {
	const cur = current(state);
	if (!cur) return [];
	if (cur.action === 'side') return [{ side: 'ct' }, { side: 't' }];
	return remaining(state).map((mapId) => ({ mapId }));
}

/** Applies one step for `team`. When the sequence ends with one map left, it becomes the decider. */
export function apply(
	state: VetoState,
	team: VetoTeam,
	choice: Choice
): { state: VetoState } | { error: VetoError } {
	const cur = current(state);
	if (!cur) return { error: 'veto_done' };
	if (team !== cur.team) return { error: 'not_your_turn' };

	let entry: Entry;
	if (cur.action === 'side') {
		if (!('side' in choice) || (choice.side !== 'ct' && choice.side !== 't')) {
			return { error: 'need_side' };
		}
		entry = { action: 'side', team, mapId: cur.mapId!, side: choice.side };
	} else {
		if (!('mapId' in choice)) return { error: 'need_map' };
		if (!remaining(state).includes(choice.mapId)) return { error: 'map_unavailable' };
		entry = { action: cur.action, team, mapId: choice.mapId };
	}

	const next: VetoState = { ...state, log: [...state.log, entry] };
	const left = remaining(next);
	if (!current(next) && left.length === 1) {
		return { state: { ...next, log: [...next.log, { action: 'decider', mapId: left[0] }] } };
	}
	return { state: next };
}

/** A uniformly random valid choice: used when a step's timer runs out with no input. */
export function randomChoice(state: VetoState, rng: Rng = cryptoRng): Choice | null {
	const options = validChoices(state);
	return options.length ? options[rng(options.length)] : null;
}

const keyOf = (c: Choice) => ('mapId' in c ? `m${c.mapId}` : `s${c.side}`);

/**
 * A team vote's outcome: the most-voted valid choice; a tie is broken at random among the leaders;
 * no valid votes → a random valid choice. Invalid votes (e.g. a map banned meanwhile) are ignored.
 */
export function tally(
	state: VetoState,
	votes: readonly Choice[],
	rng: Rng = cryptoRng
): { choice: Choice; method: 'vote' | 'random' } | null {
	const valid = new Map(validChoices(state).map((c) => [keyOf(c), c]));
	const counts = new Map<string, number>();
	for (const v of votes) {
		const k = keyOf(v);
		if (valid.has(k)) counts.set(k, (counts.get(k) ?? 0) + 1);
	}
	if (counts.size === 0) {
		const choice = randomChoice(state, rng);
		return choice ? { choice, method: 'random' } : null;
	}
	const top = Math.max(...counts.values());
	// Keep the leaders in pool/side order so the tie-break only depends on the rng.
	const leaders = [...valid.keys()].filter((k) => counts.get(k) === top);
	return { choice: valid.get(leaders[rng(leaders.length)])!, method: 'vote' };
}

export type PlayedMap = {
	mapId: number;
	/** Who picked it; null for the decider. */
	pickedBy: VetoTeam | null;
	/** 'knife' for the decider (and for picks with no side step). */
	side: ChosenSide | 'knife';
	/** The team that starts on `side`; null when knife. */
	sideBy: VetoTeam | null;
};

/** The maps to play, in order: picks as made, then the decider. */
export function playOrder(state: Pick<VetoState, 'log'>): PlayedMap[] {
	const out: PlayedMap[] = [];
	for (const e of state.log) {
		if (e.action === 'pick')
			out.push({ mapId: e.mapId, pickedBy: e.team, side: 'knife', sideBy: null });
		if (e.action === 'decider')
			out.push({ mapId: e.mapId, pickedBy: null, side: 'knife', sideBy: null });
		if (e.action === 'side') {
			const m = out.find((p) => p.mapId === e.mapId);
			if (m) Object.assign(m, { side: e.side, sideBy: e.team });
		}
	}
	return out;
}
