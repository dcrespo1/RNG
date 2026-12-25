-- The map pool Dylan's servers offer (2026-12-20); src/lib/server/maps/seed.ts has the same list
-- for fresh databases. Only databases that were already seeded are changed: on an empty maps
-- table this does nothing, and the boot seed fills it.
--  * Maps missing from the table are added, inactive for 5v5 (the 5v5 veto needs exactly 7
--    active maps, so site admins choose them at /admin/maps). Map images are imported at boot.
--  * The Wingman pool becomes exactly the Wingman maps below. 5v5 'active' flags are untouched.
WITH pool(name, display_name, wingman, ord) AS (
	VALUES
		('de_ancient', 'Ancient', false, 1),
		('de_anubis', 'Anubis', false, 2),
		('de_dust2', 'Dust II', false, 3),
		('de_inferno', 'Inferno', true, 4),
		('de_mirage', 'Mirage', false, 5),
		('de_nuke', 'Nuke', true, 6),
		('de_vertigo', 'Vertigo', true, 7),
		('de_overpass', 'Overpass', true, 8),
		('de_train', 'Train', false, 9),
		('de_cache', 'Cache', false, 10),
		('de_cbble', 'Cobblestone', true, 11),
		('cs_office', 'Office', false, 12),
		('cs_italy', 'Italy', false, 13),
		('de_debris', 'Debris', true, 14),
		('de_eldorado', 'Eldorado', true, 15),
		('de_poseidon', 'Poseidon', true, 16)
),
seeded AS (
	SELECT coalesce(max(sort_order), -1) AS top, count(*) AS n FROM maps
)
INSERT INTO maps (name, display_name, active, wingman, sort_order)
SELECT p.name, p.display_name, false, p.wingman, seeded.top + p.ord
FROM pool p, seeded
WHERE seeded.n > 0 AND NOT EXISTS (SELECT 1 FROM maps m WHERE m.name = p.name);
--> statement-breakpoint
UPDATE maps
SET
	wingman = maps.name IN (
		'de_inferno', 'de_nuke', 'de_vertigo', 'de_overpass',
		'de_cbble', 'de_debris', 'de_eldorado', 'de_poseidon'
	),
	updated_at = now()
WHERE maps.wingman IS DISTINCT FROM (maps.name IN (
	'de_inferno', 'de_nuke', 'de_vertigo', 'de_overpass',
	'de_cbble', 'de_debris', 'de_eldorado', 'de_poseidon'
));
