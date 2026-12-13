// Pure map rules: names, screenshots, fixed selection. No DB access.
import { MAPS_IN_SERIES, type Series } from '../../lobby/types';

export const MAP_NAME_RE = /^[a-z0-9_]{2,40}$/;
/** Uploads are resized to a small WebP anyway; this only bounds what we accept. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Identifies a screenshot by its magic bytes; null if it isn't a PNG, JPEG or WebP. */
export function sniffImage(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
	const b = bytes;
	if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
		return 'image/png';
	}
	if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
	if (
		b.length >= 12 &&
		String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' &&
		String.fromCharCode(...b.subarray(8, 12)) === 'WEBP'
	) {
		return 'image/webp';
	}
	return null;
}

export type FixedMapsError = 'wrong_map_count' | 'duplicate_map' | 'map_not_in_pool';

/** Fixed mode: exactly 1 (BO1) or 3 (BO3) distinct maps, all from the pool offered to the lobby. */
export function validateFixedMaps(
	series: Series,
	poolIds: readonly number[],
	chosen: readonly number[]
): FixedMapsError | null {
	if (chosen.length !== MAPS_IN_SERIES[series]) return 'wrong_map_count';
	if (new Set(chosen).size !== chosen.length) return 'duplicate_map';
	if (!chosen.every((id) => poolIds.includes(id))) return 'map_not_in_pool';
	return null;
}

/** Moves one id up or down in an ordered list; returns a new list (unchanged at the edges). */
export function move<T>(list: readonly T[], item: T, dir: 'up' | 'down'): T[] {
	const out = [...list];
	const i = out.indexOf(item);
	const j = dir === 'up' ? i - 1 : i + 1;
	if (i < 0 || j < 0 || j >= out.length) return out;
	[out[i], out[j]] = [out[j], out[i]];
	return out;
}
