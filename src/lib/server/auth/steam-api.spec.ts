import { describe, expect, it, vi } from 'vitest';
import { getPlayerSummary } from './steam-api';

const ID = '76561198000000001';

describe('getPlayerSummary', () => {
	it('returns persona and avatar', async () => {
		const fetch = vi.fn(async () =>
			Response.json({
				response: {
					players: [{ steamid: ID, personaname: 'Alice', avatarfull: 'https://a/b.jpg' }]
				}
			})
		);
		expect(await getPlayerSummary(ID, 'key', fetch)).toEqual({
			personaName: 'Alice',
			avatarUrl: 'https://a/b.jpg'
		});
	});

	it('returns null without a key, without calling Steam', async () => {
		const fetch = vi.fn();
		expect(await getPlayerSummary(ID, undefined, fetch)).toBeNull();
		expect(fetch).not.toHaveBeenCalled();
	});

	it('returns null when Steam fails or answers garbage', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(
			await getPlayerSummary(
				ID,
				'k',
				vi.fn(async () => new Response('', { status: 503 }))
			)
		).toBeNull();
		expect(
			await getPlayerSummary(
				ID,
				'k',
				vi.fn(async () => Response.json({ nope: 1 }))
			)
		).toBeNull();
	});
});
