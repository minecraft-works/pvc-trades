-- Larger map art pictures (ADR-049): maps players saw side by side in item frames on one wall.
-- Written by the sync Worker's POST /map-art/piece (workers/sync/map-art-pieces.ts), read by the
-- history Worker's GET /map-art (pieces).
CREATE TABLE map_piece (
  key TEXT PRIMARY KEY,           -- SHA-256 of the layout (mapArtPieceKeyText in src/sync/sync-protocol.ts)
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  cells TEXT NOT NULL,            -- JSON: row by row, [hash, rotation] or null
  name TEXT NOT NULL,
  world TEXT NOT NULL,            -- the top-left frame's block
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  account TEXT NOT NULL,
  reported_at INTEGER NOT NULL,   -- ms since the epoch
  pending INTEGER NOT NULL        -- 1 until its account is trusted: never served
);

-- The pictures of each piece, so they are found and kept while a piece uses them
CREATE TABLE map_piece_cell (
  key TEXT NOT NULL REFERENCES map_piece(key) ON DELETE CASCADE,
  hash TEXT NOT NULL REFERENCES map_picture(hash),
  PRIMARY KEY (key, hash)
);

CREATE INDEX map_piece_cell_hash ON map_piece_cell (hash);
CREATE INDEX map_piece_pending_reported_at ON map_piece (pending, reported_at);
