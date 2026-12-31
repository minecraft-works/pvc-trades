-- Smoothed reasonable market prices (30-day EMA with 14-day half-life): one row
-- with the latest public JSON document (`body`) and internal EMA state (`state`,
-- including last-seen timestamps). Written hourly by scripts/history-snapshot.ts
-- (scripts/history/market-prices.ts); `body` is served as is by GET /market-prices
-- (workers/history/market-prices.ts).
CREATE TABLE market_prices (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ts INTEGER NOT NULL,    -- snapshot it belongs to (unix seconds)
  body TEXT NOT NULL,     -- public JSON document { v, at, prices }
  state TEXT NOT NULL     -- internal EMA state { at, entries: { key: { p, t } } }
);
