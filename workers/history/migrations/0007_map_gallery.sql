-- The Map Art gallery (ADR-049): every map art picture players sent from the game, linked to a shop's
-- item or not, with its name and where it was seen. Written by the sync Worker's POST /map-art
-- (workers/sync/map-art-reports.ts), read by the history Worker's GET /map-art (gallery).
CREATE TABLE map_gallery (
  hash TEXT PRIMARY KEY REFERENCES map_picture(hash),
  name TEXT NOT NULL,             -- the map's custom name, '' for none
  world TEXT NOT NULL,            -- where it was last seen; '' when nobody said
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  map_id INTEGER NOT NULL,
  account TEXT NOT NULL,          -- the account that last sent it
  reported_at INTEGER NOT NULL,   -- ms since the epoch
  pending INTEGER NOT NULL        -- 1 until its account is trusted: never served
);

CREATE INDEX map_gallery_pending_reported_at ON map_gallery (pending, reported_at);

-- The pictures published before the gallery are in it too
INSERT INTO map_gallery (hash, name, world, x, y, z, map_id, account, reported_at, pending)
  SELECT hash, CASE WHEN type = 'FILLED_MAP' THEN name ELSE '' END, '', 0, 0, 0, map_id, account, max(reported_at), 0
  FROM map_art GROUP BY hash;
