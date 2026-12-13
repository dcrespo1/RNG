import { describe, expect, it, vi } from 'vitest';
import { buildLoginUrl, STEAM_OPENID_ENDPOINT, verifyAssertion } from './openid';

const ORIGIN = 'https://pug.example';
const CALLBACK = `${ORIGIN}/auth/steam/callback`;
const STEAM_ID = '76561198000000001';
const NOW = new Date('2026-12-13T16:40:30Z');

/** A well-formed id_res assertion, as Steam would send it back. */
function assertion(overrides: Record<string, string | null> = {}) {
	const p: Record<string, string | null> = {
		'openid.ns': 'http://specs.openid.net/auth/2.0',
		'openid.mode': 'id_res',
		'openid.op_endpoint': STEAM_OPENID_ENDPOINT,
		'openid.claimed_id': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
		'openid.identity': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
		'openid.return_to': CALLBACK,
		'openid.response_nonce': '2026-12-13T16:40:00ZabcDEF123=',
		'openid.assoc_handle': '1234567890',
		'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
		'openid.sig': 'c2lnbmF0dXJl',
		...overrides
	};
	const url = new URL(CALLBACK);
	for (const [k, v] of Object.entries(p)) if (v !== null) url.searchParams.set(k, v);
	return url;
}

/**
 * Stand-in for Steam's check_authentication: it accepts only the exact signed values of the
 * original assertion, the way a real signature check would.
 */
function fakeSteam(genuine = assertion()) {
	return vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
		const body = new URLSearchParams(init?.body as URLSearchParams);
		expect(body.get('openid.mode')).toBe('check_authentication');
		const signed = (genuine.searchParams.get('openid.signed') ?? '').split(',');
		const untouched = signed.every(
			(f) => f === 'mode' || body.get(`openid.${f}`) === genuine.searchParams.get(`openid.${f}`)
		);
		return new Response(`ns:http://specs.openid.net/auth/2.0\nis_valid:${untouched}\n`);
	});
}

describe('buildLoginUrl', () => {
	it('points at Steam with identifier_select and our callback', () => {
		const url = new URL(buildLoginUrl(ORIGIN, '/auth/steam/callback'));
		expect(url.origin + url.pathname).toBe(STEAM_OPENID_ENDPOINT);
		expect(url.searchParams.get('openid.mode')).toBe('checkid_setup');
		expect(url.searchParams.get('openid.return_to')).toBe(CALLBACK);
		expect(url.searchParams.get('openid.realm')).toBe(ORIGIN);
		expect(url.searchParams.get('openid.claimed_id')).toBe(
			'http://specs.openid.net/auth/2.0/identifier_select'
		);
	});
});

describe('verifyAssertion', () => {
	it('accepts a genuine assertion confirmed by Steam', async () => {
		const fetch = fakeSteam();
		const res = await verifyAssertion({ callbackUrl: assertion(), fetch, now: NOW });
		expect(res).toEqual({ ok: true, steamId: STEAM_ID });
		expect(fetch).toHaveBeenCalledOnce();
	});

	it('rejects a forged callback with a tampered claimed_id (Steam says is_valid:false)', async () => {
		const forged = `https://steamcommunity.com/openid/id/76561198999999999`;
		const fetch = fakeSteam();
		const res = await verifyAssertion({
			callbackUrl: assertion({ 'openid.claimed_id': forged, 'openid.identity': forged }),
			fetch,
			now: NOW
		});
		expect(res).toEqual({ ok: false, reason: 'steam rejected the assertion' });
		expect(fetch).toHaveBeenCalledOnce();
	});

	it('rejects when Steam does not confirm, even if everything looks right', async () => {
		const fetch = vi.fn(async () => new Response('is_valid:false\n'));
		const res = await verifyAssertion({ callbackUrl: assertion(), fetch, now: NOW });
		expect(res.ok).toBe(false);
	});

	it.each([
		['a non-Steam op_endpoint', { 'openid.op_endpoint': 'https://evil.example/openid' }],
		[
			'a non-Steam claimed_id',
			{ 'openid.claimed_id': 'https://evil.example/id/76561198000000001' }
		],
		[
			'identity differing from claimed_id',
			{ 'openid.identity': 'https://steamcommunity.com/openid/id/76561198000000002' }
		],
		[
			'return_to on another host',
			{ 'openid.return_to': 'https://evil.example/auth/steam/callback' }
		],
		['return_to on another path', { 'openid.return_to': `${ORIGIN}/elsewhere` }],
		[
			'claimed_id missing from signed',
			{ 'openid.signed': 'signed,op_endpoint,identity,return_to,response_nonce,assoc_handle' }
		],
		['a stale nonce', { 'openid.response_nonce': '2026-12-13T15:00:00Zold' }],
		['a garbage nonce', { 'openid.response_nonce': 'nope' }],
		['a wrong mode', { 'openid.mode': 'checkid_setup' }],
		['a missing ns', { 'openid.ns': null }]
	])('rejects %s without asking Steam', async (_label, overrides) => {
		const fetch = fakeSteam();
		const res = await verifyAssertion({ callbackUrl: assertion(overrides), fetch, now: NOW });
		expect(res.ok).toBe(false);
		expect(fetch).not.toHaveBeenCalled();
	});

	it('reports a cancelled sign-in', async () => {
		const url = new URL(CALLBACK);
		url.searchParams.set('openid.mode', 'cancel');
		expect(await verifyAssertion({ callbackUrl: url, now: NOW })).toEqual({
			ok: false,
			reason: 'cancelled'
		});
	});

	it('fails closed when Steam is unreachable or errors', async () => {
		const down = vi.fn(async () => {
			throw new Error('ECONNRESET');
		});
		expect((await verifyAssertion({ callbackUrl: assertion(), fetch: down, now: NOW })).ok).toBe(
			false
		);
		const err = vi.fn(async () => new Response('oops', { status: 500 }));
		expect((await verifyAssertion({ callbackUrl: assertion(), fetch: err, now: NOW })).ok).toBe(
			false
		);
	});
});
