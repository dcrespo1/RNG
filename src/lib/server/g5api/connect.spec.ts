import { describe, expect, it } from 'vitest';
import { signInOutcome } from './connect';

describe('signInOutcome', () => {
	const errors = [null, 'not_allowed', 'login_failed', 'something_else', ''];

	it.each(errors)('a signed-in user wins over loginError %j', (loginError) => {
		expect(signInOutcome(true, false, loginError)).toBe('signed_in');
		expect(signInOutcome(true, true, loginError)).toBe('signed_in');
	});

	it.each(errors)('G5API unreachable (loginError %j)', (loginError) => {
		expect(signInOutcome(false, true, loginError)).toBe('unreachable');
	});

	it('not_allowed: not on the allowlist', () => {
		expect(signInOutcome(false, false, 'not_allowed')).toBe('not_listed');
	});

	it.each([null, 'login_failed', 'something_else', ''])('%j: sign-in incomplete', (loginError) => {
		expect(signInOutcome(false, false, loginError)).toBe('incomplete');
	});
});
