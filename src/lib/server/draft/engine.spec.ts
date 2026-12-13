import { describe, expect, it } from 'vitest';
import {
	applyPick,
	checkStart,
	isComplete,
	onTheClock,
	pickSequence,
	remaining,
	rosters,
	type DraftState
} from './engine';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

function draft(overrides: Partial<DraftState> = {}): DraftState {
	return {
		teamSize: 5,
		order: 'alternate',
		firstPick: 1,
		captains: { 1: 'capA', 2: 'capB' },
		pool: ids(8),
		picks: [],
		...overrides
	};
}

function pickAll(s: DraftState): DraftState {
	while (!isComplete(s)) {
		const team = onTheClock(s)!;
		const res = applyPick(s, s.captains[team], remaining(s)[0]);
		if ('error' in res) throw new Error(res.error);
		s = res.state;
	}
	return s;
}

describe('pickSequence', () => {
	it('alternates 1-2-1-2', () => {
		expect(pickSequence('alternate', 8, 1)).toEqual([1, 2, 1, 2, 1, 2, 1, 2]);
		expect(pickSequence('alternate', 4, 2)).toEqual([2, 1, 2, 1]);
	});
	it('snakes 1-2-2-1', () => {
		expect(pickSequence('snake', 8, 1)).toEqual([1, 2, 2, 1, 1, 2, 2, 1]);
		expect(pickSequence('snake', 6, 2)).toEqual([2, 1, 1, 2, 2, 1]);
		expect(pickSequence('snake', 2, 1)).toEqual([1, 2]);
	});
	it.each([2, 3, 4, 5])('gives both teams the same number of picks at %iv%i', (size) => {
		for (const order of ['alternate', 'snake'] as const) {
			const seq = pickSequence(order, size * 2 - 2, 1);
			expect(seq.filter((t) => t === 1).length).toBe(size - 1);
			expect(seq.filter((t) => t === 2).length).toBe(size - 1);
		}
	});
});

describe('applyPick', () => {
	it('follows the sequence and fills both teams', () => {
		for (const order of ['alternate', 'snake'] as const) {
			for (const firstPick of [1, 2] as const) {
				const done = pickAll(draft({ order, firstPick }));
				const seq = pickSequence(order, 8, firstPick);
				expect(done.picks.map((p) => p.team)).toEqual(seq);
				const r = rosters(done);
				expect(r[1]).toHaveLength(5);
				expect(r[2]).toHaveLength(5);
				expect(new Set([...r[1], ...r[2]]).size).toBe(10);
			}
		}
	});

	it('assigns the last remaining player automatically', () => {
		let s = draft({ teamSize: 2, pool: ['x', 'y'] });
		const res = applyPick(s, 'capA', 'x');
		if ('error' in res) throw new Error(res.error);
		s = res.state;
		expect(s.picks).toEqual([
			{ team: 1, steamId: 'x' },
			{ team: 2, steamId: 'y' }
		]);
		expect(isComplete(s)).toBe(true);
	});

	it('rejects a non-captain', () => {
		expect(applyPick(draft(), 'p0', 'p1')).toEqual({ error: 'not_captain' });
	});

	it('rejects the captain who is not on the clock', () => {
		expect(applyPick(draft(), 'capB', 'p0')).toEqual({ error: 'not_your_turn' });
		expect(applyPick(draft({ firstPick: 2 }), 'capA', 'p0')).toEqual({ error: 'not_your_turn' });
	});

	it('rejects out-of-turn in snake order (second pick of a pair goes to the same team)', () => {
		let s = draft({ order: 'snake' });
		s = (applyPick(s, 'capA', 'p0') as { state: DraftState }).state;
		s = (applyPick(s, 'capB', 'p1') as { state: DraftState }).state;
		expect(applyPick(s, 'capA', 'p2')).toEqual({ error: 'not_your_turn' });
		expect(applyPick(s, 'capB', 'p2')).toHaveProperty('state');
	});

	it('rejects picking an already picked player', () => {
		const s = (applyPick(draft(), 'capA', 'p0') as { state: DraftState }).state;
		expect(applyPick(s, 'capB', 'p0')).toEqual({ error: 'already_picked' });
	});

	it('rejects players outside the pool: captains, self, strangers', () => {
		expect(applyPick(draft(), 'capA', 'capB')).toEqual({ error: 'not_in_pool' });
		expect(applyPick(draft(), 'capA', 'capA')).toEqual({ error: 'not_in_pool' });
		expect(applyPick(draft(), 'capA', 'nobody')).toEqual({ error: 'not_in_pool' });
	});

	it('rejects any pick once the draft is complete', () => {
		const done = pickAll(draft());
		expect(applyPick(done, 'capA', 'p0')).toEqual({ error: 'draft_complete' });
		expect(applyPick(done, 'capB', 'p0')).toEqual({ error: 'draft_complete' });
	});

	it('does not mutate the input state', () => {
		const s = draft();
		applyPick(s, 'capA', 'p0');
		expect(s.picks).toEqual([]);
	});
});

describe('checkStart', () => {
	const players = ['a', 'b', 'c', 'd'];
	it('accepts two distinct captains in a full lobby', () => {
		expect(checkStart(2, players, ['a', 'b'])).toBeNull();
	});
	it.each([
		[2, ['a', 'b', 'c'], ['a', 'b'], 'wrong_player_count'],
		[2, players, ['a'], 'need_two_captains'],
		[2, players, ['a', 'b', 'c'], 'need_two_captains'],
		[2, players, ['a', 'a'], 'same_captain'],
		[2, players, ['a', 'z'], 'captain_not_player']
	] as const)('size %i, players %j, captains %j → %s', (size, ps, caps, err) => {
		expect(checkStart(size, [...ps], [...caps])).toBe(err);
	});
});
