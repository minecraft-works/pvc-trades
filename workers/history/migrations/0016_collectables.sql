-- Collectables the game mod sees (ADR-057 section 6): the server's own items in a player's
-- inventory, chests, trade windows, item frames and item displays. Written by the sync Worker
-- (POST /collectables: workers/sync/collectables.ts), read by the history Worker's GET /collectables.
CREATE TABLE collectable (
  key TEXT PRIMARY KEY,           -- SHA-256 of the item's type, name, lore and enchantments, lowercase hex
  type TEXT NOT NULL,             -- as the shop feed writes it, e.g. BROWN_DYE
  name TEXT NOT NULL,             -- its custom name as plain text; '' for none
  lore TEXT NOT NULL,             -- JSON array of its lore lines, with the game's § codes
  enchant TEXT NOT NULL,          -- JSON object of its enchantments, by id with namespace
  account TEXT NOT NULL,          -- the account that last reported it
  first_at INTEGER NOT NULL,      -- ms since the epoch
  last_at INTEGER NOT NULL,
  pending INTEGER NOT NULL        -- 1 until its account is trusted: never served
);

CREATE INDEX collectable_pending_last_at ON collectable (pending, last_at);

-- Where a collectable hangs: the item frames and item displays it was seen in
CREATE TABLE collectable_place (
  key TEXT NOT NULL,              -- collectable.key
  world TEXT NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  account TEXT NOT NULL,
  reported_at INTEGER NOT NULL,   -- ms since the epoch
  pending INTEGER NOT NULL,       -- 1 until its account is trusted: never served
  PRIMARY KEY (key, world, x, y, z)
);

CREATE INDEX collectable_place_pending_reported_at ON collectable_place (pending, reported_at);
