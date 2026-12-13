/** Accounts seeded into the E2E database. The SteamID64s are made up. */
export const E2E = {
	admin: { steamId: '76561198000000001', name: 'Admin Alice' },
	member: { steamId: '76561198000000002', name: 'Member Bob' },
	/** Not on the list initially; the revocation test adds and removes it through the UI. */
	guest: { steamId: '76561198000000003', name: 'Guest Gus' },
	stranger: { steamId: '76561198000000099', name: 'Stranger Sam' },
	carl: { steamId: '76561198000000011', name: 'Carl' },
	dana: { steamId: '76561198000000012', name: 'Dana' },
	erin: { steamId: '76561198000000013', name: 'Erin' },
	frank: { steamId: '76561198000000014', name: 'Frank' }
} as const;
