-- New trades (ADR-034): when each in-stock trade was first seen. Written hourly by
-- scripts/history-snapshot.ts, which only writes the trades that appeared or went;
-- read by GET /new-trades (workers/history/new-trades.ts).
CREATE TABLE trade_seen (
  key TEXT PRIMARY KEY,         -- getTradeKey() (src/trade-key.ts): the app's row identity
  first_seen INTEGER NOT NULL,  -- snapshot it appeared in (unix seconds); 0 = baseline, never new
  gone_at INTEGER               -- first snapshot without it; NULL while it is in stock
) WITHOUT ROWID;

-- The trades in stock by first_seen: /new-trades seeks to its window, the job reads the
-- present keys. Partial, so a trade that went costs no index entry; gone_at (always NULL
-- here) makes it covering, so neither reads the table.
CREATE INDEX trade_seen_present ON trade_seen(first_seen, gone_at) WHERE gone_at IS NULL;

-- A baseline being written: its keys go in several statements, so a run that fails part-way
-- leaves this row and the next run records the rest as baseline too, not as new.
CREATE TABLE trade_seen_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  baseline_ts INTEGER NOT NULL  -- snapshot of the run that started the baseline
);
