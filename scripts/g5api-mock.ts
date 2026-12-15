// Mock G5API front: fakes G5API's Steam sign-in and session, and proxies everything else to
// Prism (which mocks and validates every request against g5api/openapi.yaml).
//
// Real G5API: /auth/steam goes through Steam, sets the `G5API` session cookie and redirects to
// its CLIENTHOME. Here /auth/steam shows a form asking which SteamID64 to be, sets
// `G5API=mock.<steamid>` and redirects to CLIENT_HOME. /isloggedin answers for that SteamID64.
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

function sessionSteamId(req: IncomingMessage): string | null {
	for (const part of (req.headers.cookie ?? '').split(';')) {
		const [name, ...rest] = part.trim().split('=');
		if (name !== COOKIE) continue;
		const value = decodeURIComponent(rest.join('='));
		const id = value.startsWith('mock.') ? value.slice(5) : '';
		return STEAM_ID.test(id) ? id : null;
	}
	return null;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function signInPage(res: ServerResponse, error = '') {
	res.writeHead(error ? 400 : 200, { 'content-type': 'text/html; charset=utf-8' });
	res.end(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Mock G5API sign-in</title></head>
<body style="font-family:system-ui;background:#111;color:#eee;max-width:32rem;margin:6rem auto">
<h1>Mock G5API sign-in</h1>
<p>Stands in for Steam sign-in on G5API. Use the same SteamID64 you are signed into RNG with.</p>
${error ? `<p role="alert" style="color:#f88">${escape(error)}</p>` : ''}
<form method="post" action="/auth/steam">
<label>SteamID64 <input name="steam_id" inputmode="numeric" autofocus required></label>
<button>Sign in to G5API</button>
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
			const id = new URLSearchParams((await readBody(req)).toString()).get('steam_id')?.trim();
			if (!id || !STEAM_ID.test(id)) return signInPage(res, 'Enter a 17-digit SteamID64.');
			res.writeHead(302, {
				'set-cookie': `${COOKIE}=${encodeURIComponent(`mock.${id}`)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`,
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
			// User id 0 owns Prism's example server (user_id 0), so the mock user can manage it.
			const id = sessionSteamId(req);
			res.writeHead(200, { 'content-type': 'application/json' });
			return res.end(
				JSON.stringify(
					id
						? { id: 0, steam_id: id, name: `Mock ${id.slice(-4)}`, admin: 0, super_admin: 0 }
						: false
				)
			);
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
