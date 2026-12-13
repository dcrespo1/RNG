import { describe, expect, it } from 'vitest';
import { CODE_ALPHABET, CODE_RE, generateCode, normalizeCode } from './codes';

describe('lobby codes', () => {
	it('uses no ambiguous characters', () => {
		for (const c of '0O1I') expect(CODE_ALPHABET).not.toContain(c);
	});

	it('generates 6-character codes from the alphabet', () => {
		for (let i = 0; i < 500; i++) expect(generateCode()).toMatch(CODE_RE);
	});

	it.each([
		['abc234', 'ABC234'],
		[' abc-234 ', 'ABC234'],
		['ABC 234', 'ABC234'],
		['https://pug.example/lobby/ABC234', 'ABC234'],
		['http://localhost:3000/lobby/abc234?x=1', 'ABC234']
	])('normalizes %j', (input, out) => expect(normalizeCode(input)).toBe(out));

	it.each(['', 'ABC23', 'ABC2345', 'ABC0O1', 'ABCI23', 'AB!234'])('rejects %j', (input) =>
		expect(normalizeCode(input)).toBeNull()
	);
});
