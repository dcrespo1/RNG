/**
 * Seeded on first boot when the maps table is empty: every 5v5 and Wingman map Dylan's servers
 * offer (2026-12-20). The 5v5 veto needs exactly 7 active maps, so only the seven maps enabled on
 * the G5API instance this was built against start active; site admins switch the rest on and off
 * at /admin/maps. `wingman` marks the Wingman pool. Migration 0008 brings databases seeded from
 * the older list in line with this one.
 */
export const SEED_MAPS: { name: string; displayName: string; active: boolean; wingman: boolean }[] =
	[
		{ name: 'de_ancient', displayName: 'Ancient', active: true, wingman: false },
		{ name: 'de_anubis', displayName: 'Anubis', active: true, wingman: false },
		{ name: 'de_dust2', displayName: 'Dust II', active: true, wingman: false },
		{ name: 'de_inferno', displayName: 'Inferno', active: true, wingman: true },
		{ name: 'de_mirage', displayName: 'Mirage', active: true, wingman: false },
		{ name: 'de_nuke', displayName: 'Nuke', active: true, wingman: true },
		{ name: 'de_vertigo', displayName: 'Vertigo', active: true, wingman: true },
		{ name: 'de_overpass', displayName: 'Overpass', active: false, wingman: true },
		{ name: 'de_train', displayName: 'Train', active: false, wingman: false },
		{ name: 'de_cache', displayName: 'Cache', active: false, wingman: false },
		{ name: 'de_cbble', displayName: 'Cobblestone', active: false, wingman: true },
		{ name: 'cs_office', displayName: 'Office', active: false, wingman: false },
		{ name: 'cs_italy', displayName: 'Italy', active: false, wingman: false },
		{ name: 'de_debris', displayName: 'Debris', active: false, wingman: true },
		{ name: 'de_eldorado', displayName: 'Eldorado', active: false, wingman: true },
		{ name: 'de_poseidon', displayName: 'Poseidon', active: false, wingman: true }
	];
