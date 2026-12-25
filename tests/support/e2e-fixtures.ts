/** People who sign in through the mock G5API. The SteamID64s are made up. */
export const E2E = {
	/** A G5API super admin, which makes them RNG's site admin. */
	admin: { steamId: '76561198000000001', name: 'Admin Alice', superAdmin: true },
	member: { steamId: '76561198000000002', name: 'Member Bob' },
	/** Removed from G5API's allowlist while signed in, then allowed again. */
	guest: { steamId: '76561198000000003', name: 'Guest Gus' },
	/** Refused by G5API's allowlist. */
	stranger: { steamId: '76561198000000099', name: 'Stranger Sam' },
	carl: { steamId: '76561198000000011', name: 'Carl' },
	dana: { steamId: '76561198000000012', name: 'Dana' },
	erin: { steamId: '76561198000000013', name: 'Erin' },
	frank: { steamId: '76561198000000014', name: 'Frank' }
} as const;
