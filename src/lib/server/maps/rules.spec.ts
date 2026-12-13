import { describe, expect, it } from 'vitest';
import { move, sniffImage, validateFixedMaps } from './rules';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');

describe('sniffImage', () => {
	it('recognises PNG, JPEG and WebP by magic bytes', () => {
		expect(sniffImage(PNG)).toBe('image/png');
		expect(sniffImage(JPEG)).toBe('image/jpeg');
		expect(sniffImage(WEBP)).toBe('image/webp');
	});
	it('rejects anything else, whatever it claims to be', () => {
		expect(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
		expect(sniffImage(new TextEncoder().encode('GIF89a......'))).toBeNull();
		expect(sniffImage(new Uint8Array())).toBeNull();
	});
});

describe('validateFixedMaps', () => {
	const pool = [1, 2, 3, 4, 5, 6, 7];
	it('accepts 1 map for BO1 and 3 distinct maps for BO3', () => {
		expect(validateFixedMaps('bo1', pool, [4])).toBeNull();
		expect(validateFixedMaps('bo3', pool, [3, 1, 7])).toBeNull();
	});
	it.each([
		['bo1', [], 'wrong_map_count'],
		['bo1', [1, 2], 'wrong_map_count'],
		['bo3', [1, 2], 'wrong_map_count'],
		['bo3', [1, 2, 2], 'duplicate_map'],
		['bo3', [1, 2, 99], 'map_not_in_pool'],
		['bo1', [99], 'map_not_in_pool']
	] as const)('%s %j → %s', (series, chosen, error) => {
		expect(validateFixedMaps(series, pool, [...chosen])).toBe(error);
	});
});

describe('move', () => {
	it('swaps with the neighbour and leaves edges alone', () => {
		expect(move([1, 2, 3], 2, 'up')).toEqual([2, 1, 3]);
		expect(move([1, 2, 3], 2, 'down')).toEqual([1, 3, 2]);
		expect(move([1, 2, 3], 1, 'up')).toEqual([1, 2, 3]);
		expect(move([1, 2, 3], 3, 'down')).toEqual([1, 2, 3]);
		expect(move([1, 2, 3], 9, 'up')).toEqual([1, 2, 3]);
	});
});
