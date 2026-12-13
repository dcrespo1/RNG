import { describe, expect, it } from 'vitest';
import { checkHealth } from './index';

describe('checkHealth', () => {
	it('returns 200 when the database answers', async () => {
		const res = await checkHealth(() => Promise.resolve());
		expect(res).toEqual({ httpStatus: 200, body: { status: 'ok', db: 'ok' } });
	});

	it('returns 503 with the error when the database fails', async () => {
		const res = await checkHealth(() => Promise.reject(new Error('connection refused')));
		expect(res.httpStatus).toBe(503);
		expect(res.body).toMatchObject({ db: 'error', error: 'connection refused' });
	});

	it('returns 503 when the database hangs', async () => {
		const res = await checkHealth(() => new Promise(() => {}), 20);
		expect(res.httpStatus).toBe(503);
		expect(res.body.error).toMatch(/timed out/);
	});
});
