-- Price history (ADR-029). Written hourly by scripts/history-snapshot.ts over the
-- D1 HTTP API, read by workers/history/index.ts.

-- One row per (item, currency) pair: lowercase valuation names in base units
CREATE TABLE pair (
  id INTEGER PRIMARY KEY,
  item TEXT NOT NULL,
  currency TEXT NOT NULL,
  UNIQUE (item, currency)
);

-- Step series: a point holds from its ts until the next point of the same pair.
-- Only changed pairs are written. WITHOUT ROWID: the primary key is the only index.
CREATE TABLE price_point (
  pair_id INTEGER NOT NULL REFERENCES pair(id),
  ts INTEGER NOT NULL,          -- unix seconds, hour-aligned
  median REAL,                  -- NULL when the pair vanished
  min REAL,                     -- NULL when the pair vanished
  offers INTEGER NOT NULL,      -- in-stock offers
  shops INTEGER NOT NULL,       -- independent shops (ADR-001)
  PRIMARY KEY (pair_id, ts)
) WITHOUT ROWID;

-- One row per snapshot run
CREATE TABLE snapshot (
  ts INTEGER PRIMARY KEY,       -- unix seconds, hour-aligned
  model INTEGER NOT NULL,       -- HISTORY_MODEL_VERSION
  trades INTEGER NOT NULL,      -- in-stock trades
  pairs INTEGER NOT NULL,       -- recorded pairs
  changed INTEGER NOT NULL      -- rows written
);
