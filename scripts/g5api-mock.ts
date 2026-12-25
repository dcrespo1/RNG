// Mock G5API front: fakes G5API's Steam sign-in, allowlist and session, and proxies everything else
// to Prism (which mocks and validates every request against g5api/openapi.yaml).
//
// Real G5API: /auth/steam goes through Steam, sets the `G5API` session cookie and redirects to
// its CLIENTHOME. A Steam account that isn't allowed gets no session and is redirected to
// CLIENTHOME?loginError=not_allowed; /isloggedin also answers false for a live session whose
// account is no longer allowed.
// Here /auth/steam shows a form asking who to be (SteamID64, name, super admin) and sets
// `G5API=mock.<base64url JSON>`. Its "Refuse" button takes that SteamID64 off the allowlist, so
// using it in one browser removes someone who is signed in in another; signing in normally allows
// the id again. The refused ids live in memory.
// The cookie is host-only like G5API's, so with the mock on localhost:<port> it also reaches RNG
// on localhost:<other port> (cookies ignore ports).
//
// Run with Node's type stripping: node scripts/g5api-mock.ts
// Env: PORT (default 4010), UPSTREAM (Prism, default http://localhost:4012),
//      CLIENT_HOME (default http://localhost:3000/g5api/connected).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const PORT = Number(process.env.PORT ?? 4010);
const UPSTREAM = (process.env.UPSTREAM ?? 'http://localhost:4012').replace(/\/+$/, '');
const CLIENT_HOME = process.env.CLIENT_HOME ?? 'http://localhost:3000/g5api/connected';
const COOKIE = 'G5API';
const STEAM_ID = /^\d{17}$/;

type Session = { steam_id: string; name: string; super_admin: boolean };

/** SteamID64s the allowlist refuses. */
const refused = new Set<string>();

function encodeSession(session: Session): string {
	return `mock.${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
}

function parseSession(value: string): Session | null {
	if (!value.startsWith('mock.')) return null;
	try {
		const data: unknown = JSON.parse(Buffer.from(value.slice(5), 'base64url').toString());
		if (typeof data !== 'object' || data === null) return null;
		const { steam_id, name, super_admin } = data as Record<string, unknown>;
		if (typeof steam_id !== 'string' || !STEAM_ID.test(steam_id)) return null;
		if (typeof name !== 'string' || typeof super_admin !== 'boolean') return null;
		return { steam_id, name, super_admin };
	} catch {
		return null;
	}
}

function requestSession(req: IncomingMessage): Session | null {
	for (const part of (req.headers.cookie ?? '').split(';')) {
		const [name, ...rest] = part.trim().split('=');
		if (name === COOKIE) return parseSession(rest.join('='));
	}
	return null;
}

/** What /isloggedin answers. User id 0 owns Prism's example server (user_id 0). */
function loggedInUser(req: IncomingMessage) {
	const session = requestSession(req);
	if (!session || refused.has(session.steam_id)) return false;
	return {
		id: 0,
		steam_id: session.steam_id,
		name: session.name,
		admin: 0,
		super_admin: session.super_admin ? 1 : 0,
		small_image: '',
		medium_image: '',
		large_image: '',
		// G5API includes the user's API key; RNG must never pass it on.
		api_key: 'mock-secret-api-key'
	};
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function signInPage(res: ServerResponse, error = '') {
	res.writeHead(error ? 400 : 200, { 'content-type': 'text/html; charset=utf-8' });
	res.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Mock G5API sign-in</title></head>
<body style="font-family:system-ui;background:#111;color:#eee;max-width:32rem;margin:6rem auto">
<h1>Mock G5API sign-in</h1>
<p>Stands in for Steam sign-in on G5API.</p>
${error ? `<p role="alert" style="color:#f88">${escape(error)}</p>` : ''}
<form method="post" action="/auth/steam">
<p><label>SteamID64 <input name="steam_id" inputmode="numeric" autofocus required></label></p>
<p><label>Name <input name="name"></label> (optional)</p>
<p><label><input type="checkbox" name="super_admin"> Super admin</label></p>
<button>Sign in to G5API</button>
<button name="refuse" value="on">Refuse (not on the allowlist)</button>
</form></body></html>`);
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
	const chunks: Buffer[] = [];
	for await (const chunk of req) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks);
}

async function proxy(req: IncomingMessage, res: ServerResponse) {
	const headers = new Headers();
	for (const [k, v] of Object.entries(req.headers)) {
		if (v === undefined || k === 'host' || k === 'connection') continue;
		headers.set(k, Array.isArray(v) ? v.join(', ') : v);
	}
	const body =
		req.method === 'GET' || req.method === 'HEAD' ? undefined : new Uint8Array(await readBody(req));
	let upstream: Response;
	try {
		upstream = await fetch(UPSTREAM + req.url, {
			method: req.method,
			headers,
			body,
			redirect: 'manual'
		});
	} catch (e) {
		res.writeHead(502, { 'content-type': 'application/json' });
		res.end(JSON.stringify({ message: `Mock upstream unreachable: ${(e as Error).message}` }));
		return;
	}
	const out: Record<string, string> = {};
	upstream.headers.forEach((v, k) => {
		if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k))
			out[k] = v;
	});
	res.writeHead(upstream.status, out);
	res.end(Buffer.from(await upstream.arrayBuffer()));
}

async function handle(req: IncomingMessage, res: ServerResponse) {
	const path = new URL(req.url ?? '/', 'http://mock').pathname;
	try {
		if (path === '/auth/steam' && req.method === 'GET') return signInPage(res);
		if (path === '/auth/steam' && req.method === 'POST') {
			const form = new URLSearchParams((await readBody(req)).toString());
			const id = form.get('steam_id')?.trim();
			if (!id || !STEAM_ID.test(id)) return signInPage(res, 'Enter a 17-digit SteamID64.');
			if (form.has('refuse')) {
				refused.add(id);
				const home = new URL(CLIENT_HOME);
				home.searchParams.set('loginError', 'not_allowed');
				res.writeHead(302, { location: home.href });
				return res.end();
			}
			refused.delete(id);
			const value = encodeSession({
				steam_id: id,
				name: form.get('name')?.trim() || `Mock ${id.slice(-4)}`,
				super_admin: form.has('super_admin')
			});
			res.writeHead(302, {
				'set-cookie': `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`,
				location: CLIENT_HOME
			});
			return res.end();
		}
		if (path === '/logout') {
			res.writeHead(302, {
				'set-cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
				location: new URL('/', CLIENT_HOME).href
			});
			return res.end();
		}
		if (path === '/isloggedin') {
			res.writeHead(200, { 'content-type': 'application/json' });
			return res.end(JSON.stringify(loggedInUser(req)));
		}
		return await proxy(req, res);
	} catch (e) {
		if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
		res.end(JSON.stringify({ message: (e as Error).message }));
	}
}

const server = createServer((req, res) => void handle(req, res));

server.listen(PORT, () => {
	console.log(
		`Mock G5API on http://localhost:${PORT} (Prism at ${UPSTREAM}), CLIENTHOME ${CLIENT_HOME}`
	);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const)
	process.on(signal, () => server.close(() => process.exit(0)));
