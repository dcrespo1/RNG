export type HealthReport = {
	status: 'ok' | 'degraded';
	db: 'ok' | 'error';
	error?: string;
};

/**
 * Builds the /healthz response. 200 when every dependency answers, 503 otherwise,
 * so docker and the reverse proxy can treat a lost database as unhealthy.
 */
export async function checkHealth(
	ping: () => Promise<void>,
	timeoutMs = 2000
): Promise<{ httpStatus: 200 | 503; body: HealthReport }> {
	try {
		await Promise.race([
			ping(),
			new Promise<never>((_, reject) =>
				setTimeout(() => reject(new Error(`db ping timed out after ${timeoutMs}ms`)), timeoutMs)
			)
		]);
		return { httpStatus: 200, body: { status: 'ok', db: 'ok' } };
	} catch (err) {
		const error = err instanceof Error ? err.message : String(err);
		return { httpStatus: 503, body: { status: 'degraded', db: 'error', error } };
	}
}
