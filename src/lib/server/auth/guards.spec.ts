import { describe, expect, it } from 'vitest';
import { requireAdmin, requireUser, safeNext } from './index';

const member = {
	steamId: '76561198000000001',
	personaName: 'Dylan',
	avatarUrl: null,
	isAdmin: false,
	g5Id: 7
};
const locals = (over: Partial<App.Locals> = {}): App.Locals => ({
	user: null,
	g5Session: null,
	g5Unreachable: false,
	...over
});
function thrown(run: () => unknown): unknown {
	try {
		run();
	} catch (e) {
		return e;
	}
	return null;
}

describe('requireUser', () => {
	it('returns the signed-in user', () => {
		expect(requireUser(locals({ user: member }))).toBe(member);
	});

	it('sends anonymous visitors home, remembering where they were', () => {
		const url = new URL('http://rng.test/lobby/ABCDEF?x=1');
		expect(thrown(() => requireUser(locals(), url))).toMatchObject({
			status: 303,
			location: `/?next=${encodeURIComponent('/lobby/ABCDEF?x=1')}`
		});
		expect(thrown(() => requireUser(locals()))).toMatchObject({ status: 303, location: '/' });
	});

	it.each([requireUser, requireAdmin])('%o answers 503 while G5API is unreachable', (guard) => {
		expect(thrown(() => guard(locals({ g5Unreachable: true })))).toMatchObject({
			status: 503,
			body: { message: 'G5API is unreachable. Try again in a moment.' }
		});
	});
});

describe('requireAdmin', () => {
	it('allows a site admin', () => {
		const admin = { ...member, isAdmin: true };
		expect(requireAdmin(locals({ user: admin }))).toBe(admin);
	});

	it('sends anonymous visitors home, remembering where they were', () => {
		const url = new URL('http://rng.test/admin/maps');
		expect(thrown(() => requireAdmin(locals(), url))).toMatchObject({
			status: 303,
			location: `/?next=${encodeURIComponent('/admin/maps')}`
		});
	});

	it('refuses a member with 403', () => {
		expect(thrown(() => requireAdmin(locals({ user: member })))).toMatchObject({ status: 403 });
	});
});

describe('safeNext', () => {
	it.each(['/', '/lobby/ABCDEF', '/admin/servers?x=1'])('keeps the same-site path %s', (next) => {
		expect(safeNext(next)).toBe(next);
	});

	it.each([
		null,
		undefined,
		'',
		'lobby',
		'//evil.example',
		'/\\evil.example',
		'/\t/evil.example',
		'/\n/evil.example',
		'https://evil.example',
		'javascript:alert(1)'
	])('replaces %j with /', (next) => {
		expect(safeNext(next)).toBe('/');
	});
});
