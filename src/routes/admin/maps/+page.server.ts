import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { MAP_IMAGE_IMPORT } from '$app/env/private';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import {
	addMap,
	deleteMap,
	importMapImages,
	listMaps,
	mapsErrorMessages,
	moveMap,
	setMapImage,
	updateMap,
	updateMaps,
	type MapsError
} from '#lib/server/maps/service.js';
import { MAX_IMAGE_BYTES } from '#lib/server/maps/rules.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals, url);
	return { maps: await listMaps(db), importEnabled: MAP_IMAGE_IMPORT };
};

const id = z.coerce.number().int().positive();
const flag = z
	.literal('on')
	.optional()
	.transform((v) => v === 'on');
const toFail = (e: MapsError) => fail(400, { error: mapsErrorMessages[e] });
const done = (r: { ok: true } | { ok: false; error: MapsError }) =>
	r.ok ? { ok: true } : toFail(r.error);

export const actions: Actions = {
	add: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = z
			.object({ name: z.string(), displayName: z.string(), active: flag, wingman: flag })
			.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return toFail('bad_name');
		const res = await addMap(db, parsed.data);
		if (!res.ok) return toFail(res.error);
		// Best effort: a fresh map gets its screenshot right away when cs2-map-icons has one.
		if (MAP_IMAGE_IMPORT) {
			const name = parsed.data.name.trim().toLowerCase();
			await importMapImages(db, { mode: 'missing', names: [name] }).catch(() => null);
		}
		return { ok: true };
	},
	importImages: async ({ locals, request }) => {
		requireAdmin(locals);
		const mode = z
			.enum(['missing', 'all'])
			.catch('missing')
			.parse((await request.formData()).get('mode'));
		try {
			const r = await importMapImages(db, { mode });
			const parts = [
				`Imported ${r.imported.length}`,
				r.skipped.length ? `${r.skipped.length} already had images` : null,
				r.notFound.length ? `not in cs2-map-icons: ${r.notFound.join(', ')}` : null,
				r.failed.length ? `failed: ${r.failed.map((f) => f.name).join(', ')}` : null
			];
			return { message: parts.filter(Boolean).join(' · ') };
		} catch (e) {
			return fail(502, { error: `Couldn't reach cs2-map-icons: ${(e as Error).message}` });
		}
	},
	update: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = z
			.object({ id, displayName: z.string(), active: flag, wingman: flag })
			.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return toFail('not_found');
		const { id: mapId, ...patch } = parsed.data;
		return done(await updateMap(db, mapId, patch));
	},
	/** "Save all": every edited row at once, as JSON in the `changes` field. */
	updateAll: async ({ locals, request }) => {
		requireAdmin(locals);
		const raw = (await request.formData()).get('changes');
		let json: unknown;
		try {
			json = JSON.parse(typeof raw === 'string' ? raw : '');
		} catch {
			return toFail('not_found');
		}
		const parsed = z
			.array(
				z.object({
					id,
					displayName: z.string().max(200),
					active: z.boolean(),
					wingman: z.boolean()
				})
			)
			.min(1)
			.max(200)
			.safeParse(json);
		if (!parsed.success) return toFail('not_found');
		const res = await updateMaps(db, parsed.data);
		return res.ok
			? { message: `Saved ${parsed.data.length} map${parsed.data.length === 1 ? '' : 's'}.` }
			: toFail(res.error);
	},
	move: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = z
			.object({ id, dir: z.enum(['up', 'down']) })
			.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return toFail('not_found');
		return done(await moveMap(db, parsed.data.id, parsed.data.dir));
	},
	delete: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = id.safeParse((await request.formData()).get('id'));
		if (!parsed.success) return toFail('not_found');
		return done(await deleteMap(db, parsed.data));
	},
	image: async ({ locals, request }) => {
		requireAdmin(locals);
		const fd = await request.formData();
		const mapId = id.safeParse(fd.get('id'));
		const file = fd.get('image');
		if (!mapId.success) return toFail('not_found');
		if (!(file instanceof File) || file.size === 0) return toFail('bad_image');
		if (file.size > MAX_IMAGE_BYTES) return toFail('image_too_large');
		return done(await setMapImage(db, mapId.data, new Uint8Array(await file.arrayBuffer())));
	},
	removeImage: async ({ locals, request }) => {
		requireAdmin(locals);
		const parsed = id.safeParse((await request.formData()).get('id'));
		if (!parsed.success) return toFail('not_found');
		return done(await setMapImage(db, parsed.data, null));
	}
};
