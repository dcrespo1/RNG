import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { db } from '#lib/server/db/index.js';
import { requireAdmin } from '#lib/server/auth/index.js';
import {
	addAllowed,
	listAllowed,
	removeAllowed,
	updateAllowed
} from '#lib/server/auth/allowlist.js';
import { steamId64, steamIdInput } from '#lib/server/steam-id.js';
import type { Actions, PageServerLoad } from './$types';

const addSchema = z.object({
	steamId: steamIdInput,
	note: z.string().trim().max(200).optional(),
	isAdmin: z
		.literal('on')
		.optional()
		.transform((v) => v === 'on')
});

const updateSchema = z.object({
	steamId: steamId64,
	newSteamId: steamIdInput,
	note: z.string().trim().max(200).optional(),
	isAdmin: z
		.literal('on')
		.optional()
		.transform((v) => v === 'on')
});

const updateMessages = {
	already_listed: 'That SteamID64 is already on the list.',
	not_listed: 'That SteamID64 is not on the list any more.',
	self: "You can't change your own SteamID64 or remove your own site-admin flag.",
	last_admin: "You can't demote the last site admin."
} as const;

const messages = {
	already_listed: 'That SteamID64 is already on the list.',
	not_listed: 'That SteamID64 is not on the list.',
	self: "You can't remove yourself.",
	last_admin: "You can't remove the last site admin."
} as const;

export const load: PageServerLoad = async ({ locals }) => {
	const me = requireAdmin(locals);
	return { entries: await listAllowed(db), me: me.steamId };
};

export const actions: Actions = {
	add: async ({ locals, request }) => {
		requireAdmin(locals);
		const form = Object.fromEntries(await request.formData());
		const steamId = typeof form.steamId === 'string' ? form.steamId : '';
		const parsed = addSchema.safeParse(form);
		if (!parsed.success) {
			return fail(400, { action: 'add', error: parsed.error.issues[0].message, steamId });
		}
		const res = await addAllowed(db, parsed.data);
		if (!res.ok) return fail(409, { action: 'add', error: messages[res.error], steamId });
		return { action: 'add', added: parsed.data.steamId };
	},
	update: async ({ locals, request }) => {
		const me = requireAdmin(locals);
		const form = Object.fromEntries(await request.formData());
		const editing = typeof form.steamId === 'string' ? form.steamId : '';
		const parsed = updateSchema.safeParse(form);
		if (!parsed.success) {
			return fail(400, { action: 'update', error: parsed.error.issues[0].message, editing });
		}
		const { steamId, newSteamId, note, isAdmin } = parsed.data;
		const res = await updateAllowed(
			db,
			steamId,
			{ steamId: newSteamId, note, isAdmin },
			me.steamId
		);
		if (!res.ok) return fail(409, { action: 'update', error: updateMessages[res.error], editing });
		return { action: 'update', updated: newSteamId };
	},
	remove: async ({ locals, request }) => {
		const me = requireAdmin(locals);
		const parsed = steamId64.safeParse((await request.formData()).get('steamId'));
		if (!parsed.success) return fail(400, { action: 'remove', error: 'Bad SteamID64' });
		const res = await removeAllowed(db, parsed.data, me.steamId);
		if (!res.ok) return fail(409, { action: 'remove', error: messages[res.error] });
		return { action: 'remove', removed: parsed.data };
	}
};
