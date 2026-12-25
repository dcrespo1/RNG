// See https://svelte.dev/docs/kit/types#app.d.ts
import type { SessionUser } from '#lib/server/auth/session.js';

declare global {
	namespace App {
		interface Locals {
			user: SessionUser | null;
			/** The member's G5API cookie value, set only when signed in. Never sent to the browser. */
			g5Session: string | null;
			/** G5API couldn't say who the visitor is. */
			g5Unreachable: boolean;
		}
	}
}

export {};
