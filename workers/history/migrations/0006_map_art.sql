-- Map art pictures reported from the game mod (ADR-049, docs/map-art.md). Written by the sync
-- Worker's POST /map-art (workers/sync/map-art-reports.ts), read by the history Worker's
-- GET /map-art (workers/history/map-art.ts), which also deletes old rows in its daily retention run.

-- One row per picture: the 16,384 colour indices, raw deflate, base64
CREATE TABLE map_picture (
  hash TEXT PRIMARY KEY,          -- SHA-256 of the indices, lowercase hex
  colors TEXT NOT NULL,
  first_seen INTEGER NOT NULL     -- ms since the epoch
);

-- The published pictures of the items shops sell: a filled map keeps every picture seen under its
-- name (part 0), a bundle one per slot (part)
CREATE TABLE map_art (
  world TEXT NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  type TEXT NOT NULL,             -- FILLED_MAP or BUNDLE
  name TEXT NOT NULL,             -- custom name as the feed writes it, '' for none
  part INTEGER NOT NULL,          -- a bundle's slot, 0 for a filled map
  hash TEXT NOT NULL REFERENCES map_picture(hash),
  parts INTEGER NOT NULL,         -- maps in the bundle, 0 for a filled map
  map_id INTEGER NOT NULL,
  account TEXT NOT NULL,          -- the account that last reported it
  reported_at INTEGER NOT NULL,   -- ms since the epoch
  PRIMARY KEY (world, x, y, z, type, name, part, hash)
);

-- Reports of accounts not trusted (yet): never served, published once the account is trusted
CREATE TABLE map_art_pending (
  account TEXT NOT NULL,
  world TEXT NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  part INTEGER NOT NULL,
  hash TEXT NOT NULL REFERENCES map_picture(hash),
  parts INTEGER NOT NULL,
  map_id INTEGER NOT NULL,
  reported_at INTEGER NOT NULL,
  PRIMARY KEY (account, world, x, y, z, type, name, part, hash)
);

CREATE INDEX map_art_pending_reported_at ON map_art_pending (reported_at);
