-- Hourly currency-graph exchange rate history (ADR-069): one step series per
-- (from_currency, to_currency) pair in base units, computed from the same
-- stock-weighted & 30-day smoothed CurrencyGraph used everywhere in the app
-- (direct or multi-hop composed). Only changed points (>0.5%) are written.
CREATE TABLE rate_point (
  from_currency TEXT NOT NULL,
  to_currency TEXT NOT NULL,
  ts INTEGER NOT NULL,          -- unix seconds, hour-aligned
  buy REAL,                     -- NULL when unavailable on this side
  sell REAL,                    -- NULL when unavailable on this side
  PRIMARY KEY (from_currency, to_currency, ts)
) WITHOUT ROWID;
