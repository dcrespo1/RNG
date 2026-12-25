import { g5LogoutUrl } from '#lib/server/g5api/index.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, url }) => {
	// A G5API session can end between two clicks, and SvelteKit only reruns a load on navigation
	// when something it read has changed: reading the path makes every new URL ask again.
	void url.pathname;
	return { user: locals.user, g5Unreachable: locals.g5Unreachable, logoutUrl: g5LogoutUrl() };
};
