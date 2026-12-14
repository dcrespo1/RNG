// The only code that talks to G5API. Request and response shapes come from the generated
// schema.d.ts (task g5:gen), so a call that disagrees with openapi.yaml fails the typecheck.
import createClient from 'openapi-fetch';
import type { components, paths } from './schema';

type Schemas = components['schemas'];
export type G5Server = Schemas['Server'];
export type G5TeamInput = Schemas['TeamInput'];
export type G5MatchInput = Schemas['MatchInput'] &
	Required<Pick<Schemas['MatchInput'], 'team1_id' | 'team2_id' | 'max_maps'>>;

export type G5Config = {
	/** Base URL including any path prefix, e.g. https://g5.example.com/api */
	baseUrl: string;
	/** The service account: sent as the `user-api: <user_id>:<api_key>` header. */
	userId: string;
	apiKey: string;
};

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
		headers: { 'user-api': `${config.userId}:${config.apiKey}` },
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
		pick: (data: unknown) => T | undefined
	): Promise<T> {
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
			const message = `G5API unreachable: ${(e as Error).message}`;
			await log(null, message);
			throw new G5ApiError(message, 'network', null);
		}
		const status = res.response.status;
		if (status >= 300 && status < 400) {
			const message =
				'G5API rejected the service account (redirected to login). Check G5API_USER_ID and G5API_API_KEY.';
			await log(status, message);
			throw new G5ApiError(message, 'auth', status);
		}
		if (!res.response.ok) {
			const message = `G5API ${method} ${path} failed (${status}): ${describe(res.error)}`;
			await log(status, message);
			throw new G5ApiError(message, 'http', status);
		}
		const value = pick(res.data);
		if (value === undefined) {
			const message = `G5API ${method} ${path} returned an unexpected body: ${describe(res.data)}`;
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
		/** Every server the service account can see (all of them when it is a G5API admin). */
		listServers: () => call('GET', '/servers', () => client.GET('/servers'), serverList),

		/** Servers not in use that the service account may use for a new match. */
		listAvailableServers: () =>
			call('GET', '/servers/available', () => client.GET('/servers/available'), serverList),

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
			call('POST', '/matches', () => client.POST('/matches', { body: [match] }), createdId)
	};
}

export type G5Api = ReturnType<typeof createG5Api>;
