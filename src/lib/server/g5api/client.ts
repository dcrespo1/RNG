// The only code that talks to G5API. Request and response shapes come from the generated
// schema.d.ts (task g5:gen), so a call that disagrees with openapi.yaml fails the typecheck.
import createClient from 'openapi-fetch';
import type { components, paths } from './schema';

type Schemas = components['schemas'];
export type G5Server = Schemas['Server'];
export type G5SessionUser = Schemas['SessionUser'];
export type G5Match = Schemas['MatchListItem'];
export type G5TeamInput = Schemas['TeamInput'];
export type G5ServerInput = Schemas['ServerInput'];
/** What RNG sends to register a server: address, port and RCON password are required. */
export type G5ServerCreate = G5ServerInput &
	Required<Pick<G5ServerInput, 'ip_string' | 'port' | 'rcon_password'>>;
/** GET /servers/{id}/status, as a value: 408 and 412 are answers, not failures. */
export type G5ServerStatus = { state: 'online' | 'offline' | 'outdated'; message: string };
export type G5MatchInput = Schemas['MatchInput'] &
	Required<Pick<Schemas['MatchInput'], 'team1_id' | 'team2_id' | 'max_maps'>>;

export type G5Config = {
	/** Base URL including any path prefix, e.g. https://g5.example.com/api */
	baseUrl: string;
	/**
	 * The acting member's own G5API session: the value of their `G5API` cookie, forwarded from
	 * their request. Never stored or logged. null for an anonymous client, which can only use
	 * G5API's public endpoints (e.g. GET /matches); anything else gets the login redirect.
	 */
	session: string | null;
};

/** G5API's passport session cookie (securitySchemes.sessionCookie). */
export const G5_SESSION_COOKIE = 'G5API';

/** One request, as written to g5api_calls. Never contains credentials. */
export type G5Call = {
	method: string;
	path: string;
	status: number | null;
	ms: number;
	error: string | null;
};

export class G5ApiError extends Error {
	constructor(
		message: string,
		readonly kind: 'auth' | 'http' | 'network' | 'bad_response',
		readonly status: number | null
	) {
		super(message);
		this.name = 'G5ApiError';
	}
}

export type G5ApiOptions = {
	fetch?: typeof fetch;
	onCall?: (call: G5Call) => void | Promise<void>;
	/** Per-request timeout. */
	timeoutMs?: number;
};

const ERROR_MAX = 2000;

/** G5API errors are `{ message }` (or `{ error }`) JSON, or plain text. */
function describe(body: unknown): string {
	if (body && typeof body === 'object') {
		const b = body as Record<string, unknown>;
		const m = b.message ?? b.error;
		if (typeof m === 'string' && m) return m;
		return JSON.stringify(body).slice(0, ERROR_MAX);
	}
	return typeof body === 'string' && body ? body.slice(0, ERROR_MAX) : 'no details';
}

export function createG5Api(config: G5Config, opts: G5ApiOptions = {}) {
	const fetchFn = opts.fetch ?? fetch;
	const timeoutMs = opts.timeoutMs ?? 15_000;
	const client = createClient<paths>({
		baseUrl: config.baseUrl.replace(/\/+$/, ''),
		headers:
			config.session === null
				? {}
				: { cookie: `${G5_SESSION_COOKIE}=${encodeURIComponent(config.session)}` },
		// Unauthenticated calls get a 302 to /auth/steam: report it, never follow it.
		redirect: 'manual',
		fetch: (req: Request) => fetchFn(req, { signal: AbortSignal.timeout(timeoutMs) })
	});

	/**
	 * Runs one request: times it, logs it, and turns every failure (network, redirect to login,
	 * non-2xx, malformed body) into a G5ApiError.
	 */
	async function call<T>(
		method: string,
		path: string,
		run: () => Promise<{ data?: unknown; error?: unknown; response: Response }>,
		pick: (data: unknown, status: number) => T | undefined,
		{
			accept = [],
			secretBody = false
		}: {
			/** Non-2xx statuses that are answers rather than failures; their body goes to pick. */
			accept?: readonly number[];
			/** The response can hold credentials, so errors and the log quote none of it. */
			secretBody?: boolean;
		} = {}
	): Promise<T> {
		const detail = (body: unknown) => (secretBody ? '' : `: ${describe(body)}`);
		const started = performance.now();
		const log = async (status: number | null, error: string | null) => {
			await opts.onCall?.({
				method,
				path,
				status,
				ms: Math.round(performance.now() - started),
				error
			});
		};
		let res: Awaited<ReturnType<typeof run>>;
		try {
			res = await run();
		} catch (e) {
			// A JSON parse error quotes the text it choked on.
			const reason =
				secretBody && e instanceof SyntaxError ? 'unreadable response' : (e as Error).message;
			const message = `G5API unreachable: ${reason}`;
			await log(null, message);
			throw new G5ApiError(message, 'network', null);
		}
		const status = res.response.status;
		if (status >= 300 && status < 400) {
			const message = 'Your sign-in has expired. Sign in again, then retry.';
			await log(status, message);
			throw new G5ApiError(message, 'auth', status);
		}
		const accepted = accept.includes(status);
		if (!res.response.ok && !accepted) {
			const message = `G5API ${method} ${path} failed (${status})${detail(res.error)}`;
			await log(status, message);
			throw new G5ApiError(message, 'http', status);
		}
		const value = pick(accepted ? res.error : res.data, status);
		if (value === undefined) {
			const message = `G5API ${method} ${path} returned an unexpected body${detail(res.data)}`;
			await log(status, message);
			throw new G5ApiError(message, 'bad_response', status);
		}
		await log(status, null);
		return value;
	}

	const serverList = (data: unknown) => (data as { servers?: G5Server[] } | undefined)?.servers;
	const createdId = (data: unknown) => {
		const id = (data as { id?: unknown } | undefined)?.id;
		return typeof id === 'number' && Number.isInteger(id) ? id : undefined;
	};

	return {
		/** The G5API user behind the session, or null when the session is missing or expired. */
		whoami: () =>
			call(
				'GET',
				'/isloggedin',
				() => client.GET('/isloggedin'),
				(data): { user: G5SessionUser | null } | undefined =>
					data === false
						? { user: null }
						: data &&
							  typeof data === 'object' &&
							  typeof (data as G5SessionUser).steam_id === 'string'
							? { user: data }
							: undefined,
				// The body holds the user's API key.
				{ secretBody: true }
			).then((r) => r.user),

		/** Every server this user can see (public ones and their own; all for G5API admins). */
		listServers: () => call('GET', '/servers', () => client.GET('/servers'), serverList),

		/** Servers not in use that this user may use for a new match. */
		listAvailableServers: () =>
			call('GET', '/servers/available', () => client.GET('/servers/available'), serverList),

		/** Servers this user owns. */
		listMyServers: () =>
			call('GET', '/servers/myservers', () => client.GET('/servers/myservers'), serverList),

		/**
		 * Registers a server owned by this user. G5API saves it even when it doesn't answer over
		 * RCON, but then omits the new id (id: null).
		 */
		createServer: (server: G5ServerCreate) =>
			call(
				'POST',
				'/servers',
				() => client.POST('/servers', { body: [server] }),
				(data) => (data && typeof data === 'object' ? { id: createdId(data) ?? null } : undefined)
			),

		/** Owner or G5API super admin. Fields left undefined are unchanged. */
		updateServer: (id: number, server: G5ServerInput) =>
			call(
				'PUT',
				'/servers',
				() => client.PUT('/servers', { body: [{ server_id: id, ...server }] }),
				() => true as const
			),

		/** Owner or G5API super admin; refused while the server is in use. */
		deleteServer: (id: number) =>
			call(
				'DELETE',
				'/servers',
				() => client.DELETE('/servers', { body: [{ server_id: id }] }),
				() => true as const
			),

		/** Pings the server over RCON (owner or G5API super admin). */
		serverStatus: (id: number) =>
			call(
				'GET',
				'/servers/{server_id}/status',
				() => client.GET('/servers/{server_id}/status', { params: { path: { server_id: id } } }),
				(body, status): G5ServerStatus => ({
					state: status === 408 ? 'offline' : status === 412 ? 'outdated' : 'online',
					message: describe(body)
				}),
				{ accept: [408, 412] }
			),

		createTeam: (team: G5TeamInput) =>
			call('POST', '/teams', () => client.POST('/teams', { body: [team] }), createdId),

		updateTeam: (id: number, team: G5TeamInput) =>
			call(
				'PUT',
				'/teams',
				() => client.PUT('/teams', { body: [{ id, ...team }] }),
				() => true as const
			),

		createMatch: (match: G5MatchInput) =>
			call('POST', '/matches', () => client.POST('/matches', { body: [match] }), createdId),

		/** Every match G5API has that isn't cancelled (it answers 404 when there are none). */
		listMatches: () =>
			call(
				'GET',
				'/matches',
				() => client.GET('/matches'),
				(data, status): G5Match[] | undefined =>
					status === 404 ? [] : (data as { matches?: G5Match[] } | undefined)?.matches,
				{ accept: [404] }
			),

		/**
		 * Cancels a match: G5API ends it on the game server (if it answers) and frees the server.
		 * The match's owner or a G5API admin.
		 */
		cancelMatch: (id: number) =>
			call(
				'GET',
				'/matches/{match_id}/cancel',
				() => client.GET('/matches/{match_id}/cancel', { params: { path: { match_id: id } } }),
				() => true as const
			)
	};
}

export type G5Api = ReturnType<typeof createG5Api>;
