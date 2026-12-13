// Postgres LISTEN/NOTIFY → in-process fan-out. One LISTEN connection per server process; each
// lobby event loads the snapshot once and hands it to every subscriber of that lobby.
import postgres from 'postgres';
import type { LobbySnapshot } from '../../lobby/types';

export type Subscriber = (snapshot: LobbySnapshot) => void;

export type HubDeps = {
	url: string;
	channel: string;
	load: (lobbyId: string) => Promise<LobbySnapshot | null>;
};

export function createHub({ url, channel, load }: HubDeps) {
	const subscribers = new Map<string, Set<Subscriber>>();
	let listening: Promise<unknown> | null = null;

	async function publish(lobbyId: string) {
		const subs = subscribers.get(lobbyId);
		if (!subs?.size) return;
		const snap = await load(lobbyId);
		if (snap) for (const s of subs) s(snap);
	}

	function ensureListening() {
		listening ??= postgres(url, { max: 1, onnotice: () => {} }).listen(
			channel,
			(payload) => {
				try {
					const { lobbyId } = JSON.parse(payload) as { lobbyId: string };
					publish(lobbyId).catch((e) => console.error('lobby publish failed', e));
				} catch {
					console.warn(`ignoring malformed ${channel} payload`);
				}
			},
			// Runs on the first LISTEN and after every reconnect: events may have been missed while
			// disconnected, so push fresh state to everyone.
			() => {
				for (const lobbyId of subscribers.keys()) publish(lobbyId).catch(() => {});
			}
		);
		return listening;
	}

	return {
		/** Returns an unsubscribe function. */
		async subscribe(lobbyId: string, fn: Subscriber) {
			await ensureListening();
			let set = subscribers.get(lobbyId);
			if (!set) subscribers.set(lobbyId, (set = new Set()));
			set.add(fn);
			return () => {
				set.delete(fn);
				if (!set.size) subscribers.delete(lobbyId);
			};
		},
		subscriberCount: (lobbyId: string) => subscribers.get(lobbyId)?.size ?? 0
	};
}
