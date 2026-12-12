-- Bundles of map art a listed shop's trade window offered (ADR-049 section 13): how many filled maps
-- each holds, whether or not their pictures are known, so the page can tell a bundle of map art from
-- any other. Written by the sync Worker's POST /map-art/bundles (workers/sync/map-art-bundles.ts),
-- read by the history Worker's GET /map-art.
CREATE TABLE map_bundle (
  world TEXT NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  type TEXT NOT NULL,             -- BUNDLE, RED_BUNDLE…, as the feed writes it
  name TEXT NOT NULL,             -- custom name as the feed writes it, '' for none
  maps INTEGER NOT NULL,          -- the filled maps it holds
  account TEXT NOT NULL,          -- the account that last reported it
  reported_at INTEGER NOT NULL,   -- ms since the epoch
  pending INTEGER NOT NULL,       -- 1 until the account is trusted
  PRIMARY KEY (world, x, y, z, type, name)
);
