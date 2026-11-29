-- Defect location source: how the pinned coordinates were captured.
-- 'gps' = the reporter was at the defect and used their device GPS, so the
-- pin is the exact spot. 'map_pick' = the reporter placed the pin by hand
-- on the map, so the pin is approximate. The map renders the two
-- differently and keeps the "approximate" note for map_pick pins.
-- The 9 existing coordinates were seeded from landmark positions, so they
-- are all approximate and are backfilled as 'map_pick'.
ALTER TABLE defects ADD COLUMN IF NOT EXISTS location_source TEXT CHECK (location_source IN ('gps', 'map_pick'));

UPDATE defects SET location_source = 'map_pick'
WHERE location_lat IS NOT NULL AND location_lng IS NOT NULL AND location_source IS NULL;

NOTIFY pgrst, 'reload schema';
