import { describe, expect, it } from 'vitest';
import {
	BO1_7,
	BO3_7,
	alternatingBans,
	apply,
	current,
	isDone,
	playOrder,
	randomChoice,
	remaining,
	sequenceFor,
	tally,
	validChoices,
	type Choice,
	type VetoState,
	type VetoTeam
} from './engine';
import type { Rng } from '../draft/random';

const POOL = [1, 2, 3, 4, 5, 6, 7];
const start = (sequence = BO3_7, pool = POOL): VetoState => ({ sequence, pool, log: [] });
const first: Rng = () => 0;
const last: Rng = (n) => n - 1;

function run(state: VetoState, steps: [VetoTeam, Choice][]): VetoState {
	for (const [team, choice] of steps) {
		const r = apply(state, team, choice);
		if ('error' in r) throw new Error(`${team} ${JSON.stringify(choice)}: ${r.error}`);
		state = r.state;
	}
	return state;
}

describe('sequences', () => {
	it('BO3 follows the documented pro order', () => {
		expect(BO3_7.map((s) => `${s.team}:${s.action}`)).toEqual([
			'A:ban',
			'B:ban',
			'A:pick',
			'B:side',
			'B:pick',
			'A:side',
			'A:ban',
			'B:ban'
		]);
	});
	it('BO1 follows the Major order: A bans 2, B bans 3, A bans 1', () => {
		expect(BO1_7.map((s) => `${s.team}:${s.action}`)).toEqual([
			'A:ban',
			'A:ban',
			'B:ban',
			'B:ban',
			'B:ban',
			'A:ban'
		]);
	});
	it('Wingman alternates bans until one map is left', () => {
		expect(alternatingBans(4).map((s) => `${s.team}:${s.action}`)).toEqual([
			'A:ban',
			'B:ban',
			'A:ban'
		]);
		expect(alternatingBans(1)).toEqual([]);
	});
	it('chooses by format and checks the pool size', () => {
		expect(sequenceFor('bo3', false, 7)).toEqual({ sequence: [...BO3_7] });
		expect(sequenceFor('bo1', false, 7)).toEqual({ sequence: [...BO1_7] });
		expect(sequenceFor('bo1', false, 6)).toEqual({ error: 'veto_pool_size' });
		expect(sequenceFor('bo3', false, 8)).toEqual({ error: 'veto_pool_size' });
		expect(sequenceFor('bo1', true, 4)).toEqual({ sequence: alternatingBans(4) });
		expect(sequenceFor('bo1', true, 1)).toEqual({ error: 'veto_pool_size' });
		expect(sequenceFor('bo3', true, 4)).toEqual({ error: 'veto_wingman_bo1' });
	});
});

describe('BO3 veto', () => {
	it('produces 3 maps in order with sides, step by step', () => {
		let s = start();
		const expectStep = (idx: number, team: VetoTeam, action: string, mapId: number | null = null) =>
			expect(current(s)).toEqual({ idx, team, action, mapId });

		expectStep(0, 'A', 'ban');
		s = run(s, [['A', { mapId: 1 }]]);
		expectStep(1, 'B', 'ban');
		s = run(s, [['B', { mapId: 2 }]]);
		expectStep(2, 'A', 'pick');
		s = run(s, [['A', { mapId: 5 }]]);
		expectStep(3, 'B', 'side', 5);
		expect(validChoices(s)).toEqual([{ side: 'ct' }, { side: 't' }]);
		s = run(s, [['B', { side: 'ct' }]]);
		expectStep(4, 'B', 'pick');
		s = run(s, [['B', { mapId: 3 }]]);
		expectStep(5, 'A', 'side', 3);
		s = run(s, [['A', { side: 't' }]]);
		expectStep(6, 'A', 'ban');
		s = run(s, [['A', { mapId: 7 }]]);
		expectStep(7, 'B', 'ban');
		expect(remaining(s)).toEqual([4, 6]);
		s = run(s, [['B', { mapId: 4 }]]);

		expect(current(s)).toBeNull();
		expect(isDone(s)).toBe(true);
		expect(s.log.at(-1)).toEqual({ action: 'decider', mapId: 6 });
		expect(playOrder(s)).toEqual([
			{ mapId: 5, pickedBy: 'A', side: 'ct', sideBy: 'B' },
			{ mapId: 3, pickedBy: 'B', side: 't', sideBy: 'A' },
			{ mapId: 6, pickedBy: null, side: 'knife', sideBy: null }
		]);
		expect(apply(s, 'A', { mapId: 6 })).toEqual({ error: 'veto_done' });
	});
});

describe('BO1 veto', () => {
	it('leaves exactly one map, with knife for sides', () => {
		const s = run(start(BO1_7), [
			['A', { mapId: 1 }],
			['A', { mapId: 2 }],
			['B', { mapId: 3 }],
			['B', { mapId: 4 }],
			['B', { mapId: 5 }],
			['A', { mapId: 6 }]
		]);
		expect(isDone(s)).toBe(true);
		expect(playOrder(s)).toEqual([{ mapId: 7, pickedBy: null, side: 'knife', sideBy: null }]);
	});

	it('Wingman: alternating bans over a 4-map pool leave one map', () => {
		const s = run(start(alternatingBans(4), [10, 11, 12, 13]), [
			['A', { mapId: 12 }],
			['B', { mapId: 10 }],
			['A', { mapId: 13 }]
		]);
		expect(playOrder(s)).toEqual([{ mapId: 11, pickedBy: null, side: 'knife', sideBy: null }]);
	});
});

describe('rejections', () => {
	it('out of turn', () => {
		expect(apply(start(), 'B', { mapId: 1 })).toEqual({ error: 'not_your_turn' });
		const s = run(start(BO1_7), [['A', { mapId: 1 }]]);
		// BO1: A bans twice in a row; B can't jump in.
		expect(apply(s, 'B', { mapId: 2 })).toEqual({ error: 'not_your_turn' });
		const side = run(start(), [
			['A', { mapId: 1 }],
			['B', { mapId: 2 }],
			['A', { mapId: 3 }]
		]);
		expect(apply(side, 'A', { side: 'ct' })).toEqual({ error: 'not_your_turn' });
	});

	it('banned, picked, repeated and unknown maps', () => {
		const s = run(start(), [
			['A', { mapId: 1 }],
			['B', { mapId: 2 }]
		]);
		expect(apply(s, 'A', { mapId: 1 })).toEqual({ error: 'map_unavailable' });
		expect(apply(s, 'A', { mapId: 2 })).toEqual({ error: 'map_unavailable' });
		expect(apply(s, 'A', { mapId: 99 })).toEqual({ error: 'map_unavailable' });
		const picked = run(s, [
			['A', { mapId: 3 }],
			['B', { side: 't' }]
		]);
		expect(apply(picked, 'B', { mapId: 3 })).toEqual({ error: 'map_unavailable' });
	});

	it('the wrong kind of choice', () => {
		expect(apply(start(), 'A', { side: 'ct' })).toEqual({ error: 'need_map' });
		const s = run(start(), [
			['A', { mapId: 1 }],
			['B', { mapId: 2 }],
			['A', { mapId: 3 }]
		]);
		expect(apply(s, 'B', { mapId: 4 })).toEqual({ error: 'need_side' });
		expect(apply(s, 'B', { side: 'knife' } as unknown as Choice)).toEqual({ error: 'need_side' });
	});

	it('never mutates its input', () => {
		const s = start();
		apply(s, 'A', { mapId: 1 });
		expect(s.log).toEqual([]);
	});
});

describe('timeouts and team votes', () => {
	it('a random choice is always valid', () => {
		const s = run(start(), [
			['A', { mapId: 1 }],
			['B', { mapId: 2 }]
		]);
		expect(randomChoice(s, first)).toEqual({ mapId: 3 });
		expect(randomChoice(s, last)).toEqual({ mapId: 7 });
		const side = run(s, [['A', { mapId: 3 }]]);
		expect(randomChoice(side, last)).toEqual({ side: 't' });
		const done = run(start(BO1_7), [
			['A', { mapId: 1 }],
			['A', { mapId: 2 }],
			['B', { mapId: 3 }],
			['B', { mapId: 4 }],
			['B', { mapId: 5 }],
			['A', { mapId: 6 }]
		]);
		expect(randomChoice(done)).toBeNull();
	});

	it('the most-voted choice wins', () => {
		const votes = [{ mapId: 4 }, { mapId: 2 }, { mapId: 4 }];
		expect(tally(start(), votes, last)).toEqual({ choice: { mapId: 4 }, method: 'vote' });
	});

	it('a tie is broken at random among the leaders only', () => {
		const votes = [{ mapId: 6 }, { mapId: 2 }, { mapId: 5 }, { mapId: 6 }, { mapId: 2 }];
		expect(tally(start(), votes, first)).toEqual({ choice: { mapId: 2 }, method: 'vote' });
		expect(tally(start(), votes, last)).toEqual({ choice: { mapId: 6 }, method: 'vote' });
	});

	it('no votes (or only invalid ones) → random', () => {
		expect(tally(start(), [], first)).toEqual({ choice: { mapId: 1 }, method: 'random' });
		const s = run(start(), [['A', { mapId: 1 }]]);
		expect(tally(s, [{ mapId: 1 }, { side: 'ct' }], first)).toEqual({
			choice: { mapId: 2 },
			method: 'random'
		});
	});

	it('side votes', () => {
		const s = run(start(), [
			['A', { mapId: 1 }],
			['B', { mapId: 2 }],
			['A', { mapId: 3 }]
		]);
		expect(tally(s, [{ side: 't' }, { side: 'ct' }, { side: 't' }], first)).toEqual({
			choice: { side: 't' },
			method: 'vote'
		});
	});
});
