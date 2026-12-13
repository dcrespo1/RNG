import { describe, expect, it } from 'vitest';
import { canTransition } from './state';

describe('lobby state machine', () => {
	it.each([
		['open', 'teams'],
		['teams', 'maps'],
		['maps', 'ready'],
		['ready', 'launched'],
		['teams', 'open'],
		['maps', 'open'],
		['ready', 'open'],
		['ready', 'maps'],
		['open', 'cancelled'],
		['ready', 'cancelled']
	] as const)('%s → %s is allowed', (a, b) => expect(canTransition(a, b)).toBe(true));

	it.each([
		['open', 'maps'],
		['open', 'launched'],
		['teams', 'ready'],
		['launched', 'cancelled'],
		['launched', 'open'],
		['cancelled', 'open']
	] as const)('%s → %s is refused', (a, b) => expect(canTransition(a, b)).toBe(false));
});
