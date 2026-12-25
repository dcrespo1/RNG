// Test support: a G5API client whose HTTP answers come from the test, not the network.
import { createG5Api } from '../g5api/client';

export function fakeG5(respond: () => Response) {
	const seen: { path: string; cookie: string | null }[] = [];
	const fetchFn = ((req: Request) => {
		seen.push({ path: new URL(req.url).pathname, cookie: req.headers.get('cookie') });
		// A respond() that throws is a network failure.
		return new Promise<Response>((resolve) => resolve(respond()));
	}) as unknown as typeof fetch;
	const makeApi = (session: string) =>
		createG5Api({ baseUrl: 'http://g5.test/api', session }, { fetch: fetchFn });
	return { seen, makeApi };
}

export const g5User = (over: Record<string, unknown> = {}) => ({
	id: 7,
	steam_id: '76561198000000001',
	name: 'Dylan',
	admin: 0,
	super_admin: 0,
	small_image: 'https://avatars.test/s.jpg',
	medium_image: 'https://avatars.test/m.jpg',
	large_image: 'https://avatars.test/l.jpg',
	api_key: 'TOP-SECRET-KEY',
	...over
});
