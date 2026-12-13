// Map screenshots and emblems from https://github.com/MurkyYT/cs2-map-icons (assets © Valve,
// extracted from the CS2 depot). Per that repo's guidance we download once and cache in our own
// database, never hotlink, and only fetch individual files (never clone the ~2 GB repo).
import { z } from 'zod';

export const CS2_MAP_ICONS_REPO = 'https://github.com/MurkyYT/cs2-map-icons';
const RAW_PREFIX = 'https://raw.githubusercontent.com/MurkyYT/cs2-map-icons/';
export const INDEX_URL = `${RAW_PREFIX}main/data/available.json`;
const MAX_DOWNLOAD_BYTES = 12 * 1024 * 1024;

const entry = z.object({
	display_name: z.string().optional(),
	path: z.string().optional(),
	thumb_paths: z.array(z.string()).optional()
});
const index = z.object({ maps: z.record(z.string(), entry) });

export type IconsEntry = { displayName?: string; icon?: string; screenshot?: string };
export type IconsIndex = Map<string, IconsEntry>;

/** Only files inside that repo: the index is third-party data and must not steer our fetches. */
export const isRepoUrl = (u: string | undefined): u is string =>
	!!u && u.startsWith(RAW_PREFIX) && !u.includes('..');

/**
 * The map's main loading-screen shot is `<map>_png.png`; numbered ones (`<map>_1_png.png`, …) are
 * extras. Prefer the main one, else the first.
 */
export function pickScreenshot(name: string, thumbs: readonly string[]): string | undefined {
	const ok = thumbs.filter(isRepoUrl);
	return ok.find((u) => u.endsWith(`/${name}_png.png`)) ?? ok[0];
}

export function parseIndex(json: unknown): IconsIndex {
	const out: IconsIndex = new Map();
	for (const [name, m] of Object.entries(index.parse(json).maps)) {
		out.set(name, {
			displayName: m.display_name,
			icon: isRepoUrl(m.path) ? m.path : undefined,
			screenshot: pickScreenshot(name, m.thumb_paths ?? [])
		});
	}
	return out;
}

export async function fetchIndex(fetchFn: typeof fetch = fetch): Promise<IconsIndex> {
	const res = await fetchFn(INDEX_URL, { signal: AbortSignal.timeout(20_000) });
	if (!res.ok) throw new Error(`cs2-map-icons index: HTTP ${res.status}`);
	return parseIndex(await res.json());
}

export async function download(url: string, fetchFn: typeof fetch = fetch): Promise<Uint8Array> {
	if (!isRepoUrl(url)) throw new Error('refusing to fetch a URL outside cs2-map-icons');
	const res = await fetchFn(url, { signal: AbortSignal.timeout(60_000) });
	if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
	const len = Number(res.headers.get('content-length') ?? 0);
	if (len > MAX_DOWNLOAD_BYTES) throw new Error(`${url} is too large (${len} bytes)`);
	const bytes = new Uint8Array(await res.arrayBuffer());
	if (bytes.length > MAX_DOWNLOAD_BYTES) throw new Error(`${url} is too large`);
	return bytes;
}
