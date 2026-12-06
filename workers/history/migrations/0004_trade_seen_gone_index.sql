-- The daily retention run (workers/history/new-trades.ts) deletes the trades that went more
-- than 30 days ago. Without an index that read the whole table, which holds a month of
-- churn on top of the trades in stock. Partial, like trade_seen_present, so a trade in stock
-- costs no entry: it is written when a trade goes and removed when it is back or deleted.
CREATE INDEX trade_seen_gone ON trade_seen(gone_at) WHERE gone_at IS NOT NULL;
