import { asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { maps, vetoSteps } from '../db/schema';
import type { PoolMap } from '../../lobby/types';
import { MAP_NAME_RE, MAX_IMAGE_BYTES, move, sniffImage } from './rules';
import { SEED_MAPS } from './seed';
import { toIcon, toScreenshot } from './images';
import { download, fetchIndex } from './cs2-map-icons';

export type MapsError =
	| 'bad_name'
	| 'bad_display_name'
	| 'duplicate'
	| 'not_found'
	| 'in_use'
	| 'bad_image'
	| 'image_too_large';

export const mapsErrorMessages: Record<MapsError, string> = {
	bad_name: 'Map names are 2–40 lowercase letters, digits or underscores, e.g. de_mirage.',
	bad_display_name: 'Display names are 1–32 characters.',
	duplicate: 'That map is already in the pool.',
	not_found: 'No such map.',
	in_use: 'That map has been used in a lobby. Deactivate it instead.',
	bad_image: 'Screenshots must be PNG, JPEG or WebP.',
	image_too_large: 'Screenshots must be 8 MB or smaller.'
};

type R = { ok: true } | { ok: false; error: MapsError };
const fail = (error: MapsError): R => ({ ok: false, error });

/**
 * The image version the UI should use: 0 when there is no screenshot. The stored version only ever
 * grows (cached URLs are keyed on it), so it can't double as the "has image" flag.
 */
export const shownImageVersion = sql<number>`(case when ${maps.image} is null then 0 else ${maps.imageVersion} end)::int`;

export const shownIconVersion = sql<number>`(case when ${maps.icon} is null then 0 else ${maps.iconVersion} end)::int`;

const poolColumns = {
	id: maps.id,
	name: maps.name,
	displayName: maps.displayName,
	active: maps.active,
	wingman: maps.wingman,
	sortOrder: maps.sortOrder,
	imageVersion: shownImageVersion,
	iconVersion: shownIconVersion,
	imageSource: sql<PoolMap['imageSource']>`${maps.imageSource}`
};

export function listMaps(db: Db): Promise<PoolMap[]> {
	return db.select(poolColumns).from(maps).orderBy(asc(maps.sortOrder), asc(maps.id));
}

export async function seedMapsIfEmpty(db: Db): Promise<number> {
	const [any] = await db.select({ id: maps.id }).from(maps).limit(1);
	if (any) return 0;
	const rows = await db
		.insert(maps)
		.values(SEED_MAPS.map((m, i) => ({ ...m, sortOrder: i })))
		.onConflictDoNothing()
		.returning({ id: maps.id });
	return rows.length;
}

export async function addMap(
	db: Db,
	input: { name: string; displayName: string; active?: boolean; wingman?: boolean }
): Promise<R> {
	const name = input.name.trim().toLowerCase();
	const displayName = input.displayName.trim();
	if (!MAP_NAME_RE.test(name)) return fail('bad_name');
	if (!displayName || displayName.length > 32) return fail('bad_display_name');
	const [last] = await db
		.select({ max: sql<number>`coalesce(max(${maps.sortOrder}), -1)` })
		.from(maps);
	const rows = await db
		.insert(maps)
		.values({
			name,
			displayName,
			active: !!input.active,
			wingman: !!input.wingman,
			sortOrder: Number(last.max) + 1
		})
		.onConflictDoNothing()
		.returning({ id: maps.id });
	return rows.length ? { ok: true } : fail('duplicate');
}

export async function updateMap(
	db: Db,
	id: number,
	patch: { active?: boolean; wingman?: boolean; displayName?: string }
): Promise<R> {
	if (patch.displayName !== undefined) {
		patch.displayName = patch.displayName.trim();
		if (!patch.displayName || patch.displayName.length > 32) return fail('bad_display_name');
	}
	const rows = await db.update(maps).set(patch).where(eq(maps.id, id)).returning({ id: maps.id });
	return rows.length ? { ok: true } : fail('not_found');
}

/**
 * Saves several maps' edits at once (the "Save all" button): all of them or, if any is invalid
 * or missing, none.
 */
export async function updateMaps(
	db: Db,
	changes: { id: number; active?: boolean; wingman?: boolean; displayName?: string }[]
): Promise<R> {
	for (const c of changes) {
		if (c.displayName !== undefined) {
			c.displayName = c.displayName.trim();
			if (!c.displayName || c.displayName.length > 32) return fail('bad_display_name');
		}
	}
	const missing = new Error('missing map');
	try {
		await db.transaction(async (tx) => {
			for (const { id, ...patch } of changes) {
				const rows = await tx
					.update(maps)
					.set({ ...patch, updatedAt: new Date() })
					.where(eq(maps.id, id))
					.returning({ id: maps.id });
				// Throwing rolls back the rows already updated.
				if (!rows.length) throw missing;
			}
		});
	} catch (e) {
		if (e === missing) return fail('not_found');
		throw e;
	}
	return { ok: true };
}

/** Swaps a map with its neighbour and renumbers the whole pool 0..n-1. */
export async function moveMap(db: Db, id: number, dir: 'up' | 'down'): Promise<R> {
	return db.transaction(async (tx) => {
		const rows = await tx
			.select({ id: maps.id })
			.from(maps)
			.orderBy(asc(maps.sortOrder), asc(maps.id))
			.for('update');
		const ids = rows.map((r) => r.id);
		if (!ids.includes(id)) return fail('not_found');
		const next = move(ids, id, dir);
		for (const [i, mapId] of next.entries()) {
			await tx.update(maps).set({ sortOrder: i }).where(eq(maps.id, mapId));
		}
		return { ok: true };
	});
}

export async function deleteMap(db: Db, id: number): Promise<R> {
	const [used] = await db
		.select({ id: vetoSteps.mapId })
		.from(vetoSteps)
		.where(eq(vetoSteps.mapId, id))
		.limit(1);
	if (used) return fail('in_use');
	const rows = await db.delete(maps).where(eq(maps.id, id)).returning({ id: maps.id });
	return rows.length ? { ok: true } : fail('not_found');
}

/**
 * A site admin's screenshot (or null to remove it). Stored as a resized WebP. An uploaded
 * screenshot is never overwritten by an import; removing it lets the next import fill it again.
 */
export async function setMapImage(db: Db, id: number, bytes: Uint8Array | null): Promise<R> {
	let patch: { image: Buffer | null; imageType: string | null; imageSource: string | null };
	if (bytes === null) {
		patch = { image: null, imageType: null, imageSource: null };
	} else {
		if (bytes.length > MAX_IMAGE_BYTES) return fail('image_too_large');
		if (!sniffImage(bytes)) return fail('bad_image');
		let webp: Buffer;
		try {
			webp = await toScreenshot(bytes);
		} catch {
			return fail('bad_image'); // right magic bytes, but not a decodable image
		}
		patch = { image: webp, imageType: 'image/webp', imageSource: 'upload' };
	}
	const rows = await db
		.update(maps)
		.set({ ...patch, imageVersion: sql`${maps.imageVersion} + 1` })
		.where(eq(maps.id, id))
		.returning({ id: maps.id });
	return rows.length ? { ok: true } : fail('not_found');
}

export async function getMapImage(db: Db, name: string) {
	const [row] = await db
		.select({ image: maps.image, type: maps.imageType, version: maps.imageVersion })
		.from(maps)
		.where(eq(maps.name, name));
	return row?.image && row.type ? { bytes: row.image, type: row.type, version: row.version } : null;
}

export async function getMapIcon(db: Db, name: string) {
	const [row] = await db
		.select({ icon: maps.icon, version: maps.iconVersion })
		.from(maps)
		.where(eq(maps.name, name));
	return row?.icon ? { bytes: row.icon, type: 'image/webp', version: row.version } : null;
}

export type ImportReport = {
	imported: string[];
	skipped: string[];
	notFound: string[];
	failed: { name: string; error: string }[];
};

/**
 * Fills screenshots and emblems from cs2-map-icons. `missing` only touches maps without one;
 * `all` refreshes imported ones too. Uploaded screenshots are never replaced. One map failing
 * doesn't stop the others.
 */
export async function importMapImages(
	db: Db,
	opts: { mode: 'missing' | 'all'; names?: string[]; fetch?: typeof fetch } = { mode: 'missing' }
): Promise<ImportReport> {
	const report: ImportReport = { imported: [], skipped: [], notFound: [], failed: [] };
	const index = await fetchIndex(opts.fetch);
	const rows = await db
		.select({
			id: maps.id,
			name: maps.name,
			hasImage: sql<boolean>`${maps.image} is not null`,
			hasIcon: sql<boolean>`${maps.icon} is not null`,
			imageSource: maps.imageSource
		})
		.from(maps)
		.orderBy(asc(maps.sortOrder));

	for (const m of rows) {
		if (opts.names && !opts.names.includes(m.name)) continue;
		const entry = index.get(m.name);
		if (!entry || (!entry.screenshot && !entry.icon)) {
			report.notFound.push(m.name);
			continue;
		}
		const wantShot =
			!!entry.screenshot && m.imageSource !== 'upload' && (opts.mode === 'all' || !m.hasImage);
		const wantIcon = !!entry.icon && (opts.mode === 'all' || !m.hasIcon);
		if (!wantShot && !wantIcon) {
			report.skipped.push(m.name);
			continue;
		}
		try {
			const patch: Record<string, unknown> = {};
			if (wantShot) {
				patch.image = await toScreenshot(await download(entry.screenshot!, opts.fetch));
				patch.imageType = 'image/webp';
				patch.imageSource = 'cs2-map-icons';
				patch.imageVersion = sql`${maps.imageVersion} + 1`;
			}
			if (wantIcon) {
				patch.icon = await toIcon(await download(entry.icon!, opts.fetch));
				patch.iconVersion = sql`${maps.iconVersion} + 1`;
			}
			await db.update(maps).set(patch).where(eq(maps.id, m.id));
			report.imported.push(m.name);
		} catch (e) {
			report.failed.push({ name: m.name, error: (e as Error).message });
		}
	}
	return report;
}
