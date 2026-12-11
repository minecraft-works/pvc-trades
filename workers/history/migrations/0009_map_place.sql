-- Where map art hangs (ADR-049 section 10): the item frames players saw a picture or a larger
-- picture in. Written by the sync Worker (POST /map-art with a frame's seen, POST /map-art/piece,
-- POST /map-art/seen: workers/sync/map-art-places.ts), read by the history Worker's GET /map-art.
CREATE TABLE map_place (
  key TEXT NOT NULL,              -- a picture's hash (map_gallery) or a piece's key (map_piece)
  world TEXT NOT NULL,            -- the frame's block; a piece's top-left frame
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  account TEXT NOT NULL,          -- the account that last reported it
  reported_at INTEGER NOT NULL,   -- ms since the epoch
  pending INTEGER NOT NULL,       -- 1 until its account is trusted: never served
  PRIMARY KEY (key, world, x, y, z)
);

CREATE INDEX map_place_pending_reported_at ON map_place (pending, reported_at);

-- A piece's top-left frame is a place it hangs
INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending)
  SELECT key, world, x, y, z, account, reported_at, pending FROM map_piece;
