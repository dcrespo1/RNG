import { DATABASE_URL } from '$app/env/private';
import { db } from '../db/index';
import { getLobbyById, LOBBY_CHANNEL } from '../lobby/service';
import { createHub } from './hub';

export const lobbyHub = createHub({
	url: DATABASE_URL,
	channel: LOBBY_CHANNEL,
	load: (id) => getLobbyById(db, id)
});

/**
 * A Server-Sent Events response that sends the current snapshot right away, then every change.
 * Reconnecting clients (EventSource does it automatically) therefore always resync.
 */
export function lobbyEventStream(lobbyId: string, initial: () => Promise<unknown>): Response {
	const encoder = new TextEncoder();
	let cleanup = () => {};

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			let closed = false;
			const send = (chunk: string) => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(chunk));
				} catch {
					closed = true;
					cleanup();
				}
			};
			const event = (data: unknown) => send(`event: lobby\ndata: ${JSON.stringify(data)}\n\n`);

			const unsubscribe = await lobbyHub.subscribe(lobbyId, event);
			const keepalive = setInterval(() => send(': keepalive\n\n'), 25_000);
			cleanup = () => {
				closed = true;
				clearInterval(keepalive);
				unsubscribe();
			};
			send('retry: 2000\n\n');
			event(await initial());
		},
		cancel() {
			cleanup();
		}
	});

	return new Response(stream, {
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-store',
			connection: 'keep-alive',
			'x-accel-buffering': 'no'
		}
	});
}
