// Who the holder of a G5API session is. G5API decides who may sign in; RNG takes its answer.
import { z } from 'zod';
import { G5ApiError, type G5Api } from '../g5api/client';
import { steamId64 } from '../steam-id';

export type SessionUser = {
	steamId: string;
	personaName: string;
	avatarUrl: string | null;
	/** Site admin: a G5API super admin. */
	isAdmin: boolean;
	/** The G5API user id. */
	g5Id: number;
};

export type SessionCheck =
	| { status: 'signed_in'; user: SessionUser }
	| { status: 'anonymous' }
	/** G5API gave no usable answer. `reason` is safe to log. */
	| { status: 'unreachable'; reason: string };

// Only these fields are read: the body also holds the user's API key, which goes no further.
const g5UserBody = z.object({
	id: z.number().int(),
	steam_id: steamId64,
	name: z.string().nullish(),
	large_image: z.string().nullish(),
	super_admin: z.unknown().optional()
});

export async function checkSession(api: G5Api): Promise<SessionCheck> {
	let body;
	try {
		body = await api.whoami();
	} catch (e) {
		// Logged on every failed request, so only the kind of failure is kept.
		const reason =
			e instanceof G5ApiError
				? e.status === null
					? e.kind
					: `HTTP ${e.status}`
				: 'unreadable response';
		return { status: 'unreachable', reason };
	}
	if (!body) return { status: 'anonymous' };
	const parsed = g5UserBody.safeParse(body);
	if (!parsed.success) return { status: 'unreachable', reason: 'unexpected user body' };
	const { id, steam_id, name, large_image, super_admin } = parsed.data;
	return {
		status: 'signed_in',
		user: {
			steamId: steam_id,
			personaName: name?.trim() || steam_id,
			avatarUrl: large_image || null,
			isAdmin: super_admin === 1 || super_admin === true,
			g5Id: id
		}
	};
}
