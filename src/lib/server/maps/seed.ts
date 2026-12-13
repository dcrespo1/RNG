/**
 * Seeded on first boot when the maps table is empty. The 5v5 pool matches the maps enabled on the
 * G5API instance this was built against (2026-12-13). The Wingman list is a best guess: site
 * admins should check it against the current CS2 Wingman rotation on /admin/maps.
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
		{ name: 'de_overpass', displayName: 'Overpass', active: false, wingman: true }
	];
