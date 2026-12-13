// Random team split. Pure apart from the injectable random source.
import { randomInt } from 'node:crypto';
import type { TeamNo } from './engine';

export type Rng = (maxExclusive: number) => number;
export const cryptoRng: Rng = (max) => randomInt(max);

export function shuffle<T>(items: readonly T[], rng: Rng = cryptoRng): T[] {
	const a = [...items];
	for (let i = a.length - 1; i > 0; i--) {
		const j = rng(i + 1);
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
}

export type Split = Record<TeamNo, string[]>;

/** Order-free fingerprint of a split: {A,B}|{C,D} equals {D,C}|{B,A}. */
export function partitionKey(split: Split): string {
	const sides = [split[1], split[2]].map((t) => [...t].sort().join(','));
	return sides.sort().join('|');
}

/**
 * Splits an even number of players into two equal teams. With `previous`, guarantees a different
 * partition (a re-roll that changes nothing would look broken), when one exists.
 */
export function randomSplit(
	players: readonly string[],
	rng: Rng = cryptoRng,
	previous?: Split
): Split {
	if (players.length < 2 || players.length % 2) throw new Error('need an even number of players');
	const half = players.length / 2;
	const prevKey = previous ? partitionKey(previous) : null;
	let split: Split;
	let tries = 0;
	do {
		const s = shuffle(players, rng);
		split = { 1: s.slice(0, half), 2: s.slice(half) };
	} while (prevKey !== null && partitionKey(split) === prevKey && ++tries < 50);
	return split;
}

export const coinFlip = (rng: Rng = cryptoRng): TeamNo => (rng(2) === 0 ? 1 : 2);
