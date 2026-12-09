-- Shop deals for the game mod (ADR-046): one row with the latest document, every shop's
-- tradable offers and their Deal %. Written hourly by scripts/history-snapshot.ts
-- (scripts/history/shop-deals.ts); served as is by GET /shop-deals (workers/history/shop-deals.ts).
CREATE TABLE shop_deals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ts INTEGER NOT NULL,  -- snapshot it belongs to (unix seconds)
  body TEXT NOT NULL    -- the JSON document (docs/shop-deals.md), ~0.7 MB
);
