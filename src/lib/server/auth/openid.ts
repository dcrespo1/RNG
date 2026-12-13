// Minimal Steam OpenID 2.0 relying party. Steam is the only provider, so this is deliberately
// narrow: build the redirect, then verify the assertion by asking Steam (check_authentication).
// The query string on its own is never trusted.

export const STEAM_OPENID_ENDPOINT = 'https://steamcommunity.com/openid/login';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select';
const CLAIMED_ID_RE = /^https:\/\/steamcommunity\.com\/openid\/id\/(7656119\d{10})$/;
const REQUIRED_SIGNED = [
	'op_endpoint',
	'claimed_id',
	'identity',
	'return_to',
	'response_nonce',
	'assoc_handle'
];
const MAX_NONCE_AGE_MS = 5 * 60 * 1000;

export function buildLoginUrl(origin: string, callbackPath: string): string {
	const params = new URLSearchParams({
		'openid.ns': OPENID_NS,
		'openid.mode': 'checkid_setup',
		'openid.return_to': new URL(callbackPath, origin).href,
		'openid.realm': origin,
		'openid.identity': IDENTIFIER_SELECT,
		'openid.claimed_id': IDENTIFIER_SELECT
	});
	return `${STEAM_OPENID_ENDPOINT}?${params}`;
}

export type VerifyResult = { ok: true; steamId: string } | { ok: false; reason: string };

type VerifyOptions = {
	/** The full callback URL the request arrived on (query string included). */
	callbackUrl: URL;
	fetch?: typeof fetch;
	now?: Date;
};

export async function verifyAssertion({
	callbackUrl,
	fetch: fetchFn = fetch,
	now = new Date()
}: VerifyOptions): Promise<VerifyResult> {
	const q = callbackUrl.searchParams;
	const get = (k: string) => q.get(`openid.${k}`);

	if (get('mode') === 'cancel') return { ok: false, reason: 'cancelled' };
	if (get('ns') !== OPENID_NS) return { ok: false, reason: 'bad ns' };
	if (get('mode') !== 'id_res') return { ok: false, reason: 'bad mode' };
	if (get('op_endpoint') !== STEAM_OPENID_ENDPOINT) return { ok: false, reason: 'bad op_endpoint' };

	// return_to must be this exact callback (ignoring its own query string).
	const returnTo = get('return_to');
	const expected = callbackUrl.origin + callbackUrl.pathname;
	let returnToBase: string | null = null;
	try {
		if (returnTo) {
			const u = new URL(returnTo);
			returnToBase = u.origin + u.pathname;
		}
	} catch {
		/* falls through to the check below */
	}
	if (returnToBase !== expected) return { ok: false, reason: 'return_to mismatch' };

	const claimedId = get('claimed_id') ?? '';
	const match = CLAIMED_ID_RE.exec(claimedId);
	if (!match) return { ok: false, reason: 'bad claimed_id' };
	if (get('identity') !== claimedId) return { ok: false, reason: 'identity != claimed_id' };

	const signed = (get('signed') ?? '').split(',');
	const missing = REQUIRED_SIGNED.filter((f) => !signed.includes(f));
	if (missing.length) return { ok: false, reason: `unsigned fields: ${missing.join(',')}` };

	const nonce = get('response_nonce') ?? '';
	const issued = Date.parse(nonce.slice(0, 20));
	if (Number.isNaN(issued) || Math.abs(now.getTime() - issued) > MAX_NONCE_AGE_MS) {
		return { ok: false, reason: 'stale or invalid nonce' };
	}

	// Ask Steam to confirm the signature over exactly the fields we received.
	const body = new URLSearchParams();
	for (const [k, v] of q) if (k.startsWith('openid.')) body.set(k, v);
	body.set('openid.mode', 'check_authentication');

	let text: string;
	try {
		const res = await fetchFn(STEAM_OPENID_ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body,
			signal: AbortSignal.timeout(5000)
		});
		if (!res.ok) return { ok: false, reason: `steam responded ${res.status}` };
		text = await res.text();
	} catch (err) {
		return { ok: false, reason: `steam unreachable: ${(err as Error).message}` };
	}

	const isValid = text
		.split('\n')
		.map((l) => l.trim())
		.includes('is_valid:true');
	if (!isValid) return { ok: false, reason: 'steam rejected the assertion' };

	return { ok: true, steamId: match[1] };
}
