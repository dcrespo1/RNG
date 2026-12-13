import { describe, expect, it } from 'vitest';
import { coinFlip, partitionKey, randomSplit, shuffle } from './random';

const players = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe('randomSplit', () => {
	it.each([4, 6, 8, 10])('splits %i players into two equal, disjoint teams', (n) => {
		const s = randomSplit(players(n));
		expect(s[1]).toHaveLength(n / 2);
		expect(s[2]).toHaveLength(n / 2);
		expect(new Set([...s[1], ...s[2]])).toEqual(new Set(players(n)));
	});

	it('a re-roll always produces a different partition, even at 2v2 (only 3 exist)', () => {
		let prev = randomSplit(players(4));
		for (let i = 0; i < 200; i++) {
			const next = randomSplit(players(4), undefined, prev);
			expect(partitionKey(next)).not.toBe(partitionKey(prev));
			prev = next;
		}
	});

	it('refuses odd or tiny player counts', () => {
		expect(() => randomSplit(players(5))).toThrow();
		expect(() => randomSplit(players(0))).toThrow();
	});
});

describe('partitionKey', () => {
	it('ignores order within and between teams', () => {
		expect(partitionKey({ 1: ['a', 'b'], 2: ['c', 'd'] })).toBe(
			partitionKey({ 1: ['d', 'c'], 2: ['b', 'a'] })
		);
		expect(partitionKey({ 1: ['a', 'b'], 2: ['c', 'd'] })).not.toBe(
			partitionKey({ 1: ['a', 'c'], 2: ['b', 'd'] })
		);
	});
});

describe('shuffle / coinFlip', () => {
	it('uses the injected rng deterministically', () => {
		const zero = () => 0;
		expect(shuffle(['a', 'b', 'c'], zero)).toEqual(['b', 'c', 'a']);
		expect(coinFlip(() => 0)).toBe(1);
		expect(coinFlip(() => 1)).toBe(2);
	});
	it('both coin sides come up', () => {
		const seen = new Set(Array.from({ length: 200 }, () => coinFlip()));
		expect(seen).toEqual(new Set([1, 2]));
	});
});
