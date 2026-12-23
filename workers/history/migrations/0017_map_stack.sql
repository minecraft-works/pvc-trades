-- Near copies of map art, stacked on the Map Art page (ADR-049 section 17,
-- src/map-art/map-art-twins.ts, map-art-stacks.ts).

-- Two maps that show the same picture but for a few pixels: written by the hourly snapshot job
-- (scripts/history/map-twins.ts), which compares each new map pixel by pixel with the 40 maps most
-- like it by colour; served with the signatures (GET /map-art/signatures). Pairs up to 5 %.
CREATE TABLE map_twin (
  a TEXT NOT NULL,                -- the lower hash
  b TEXT NOT NULL,                -- the higher hash
  pixels INTEGER NOT NULL,        -- how many of the 16,384 pixels differ: another base colour counts one, another shade a quarter
  PRIMARY KEY (a, b)
);

CREATE INDEX map_twin_b ON map_twin (b);

-- NULL until the job compared the picture with the others; 1 after
ALTER TABLE map_picture ADD COLUMN twinned INTEGER;

-- The job reads only the pictures still to compare
CREATE INDEX map_picture_untwinned ON map_picture (hash) WHERE twinned IS NULL;

-- Stacks made by hand: a trusted player stacks photos (a picture's hash, or a larger picture's
-- key) that the page didn't, or sets one apart ('apart'). Written by the sync Worker
-- (POST /map-art/stacks: workers/sync/map-art-stacks.ts), served with the groups (GET /map-art/groups).
CREATE TABLE map_stack_member (
  photo TEXT PRIMARY KEY,         -- each photo is in one stack at most
  stack TEXT NOT NULL,            -- the stack's id, chosen by the browser that made it; 'apart' for a photo alone
  account TEXT NOT NULL,          -- who put it there
  at INTEGER NOT NULL             -- ms since the epoch
);

-- Every change, never deleted: what people stacked and set apart, to learn the automatic stacks
-- from later. to_stack NULL: back to automatic
CREATE TABLE map_stack_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,            -- ms since the epoch
  account TEXT NOT NULL,
  photo TEXT NOT NULL,
  from_stack TEXT,                -- NULL: it was stacked automatically
  to_stack TEXT
);
