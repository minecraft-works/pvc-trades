-- The map art index built on write (ADR-055). GET /map-art (workers/history/map-art-index-store.ts)
-- serves this stored copy: one state row, then the body's parts, instead of reading five whole
-- tables on every edge cache miss. The triggers below mark it dirty whenever a row it lists changes,
-- whoever writes it (the sync Worker's map art reports, the daily retention run); a GET that finds
-- it dirty rebuilds it, at most every five minutes. Pending rows are never listed, so they don't
-- mark it.

-- One row: the stored index's entity tag and the state of its builds
CREATE TABLE map_art_index (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  etag TEXT,                      -- of the stored body; NULL before the first build
  parts INTEGER NOT NULL,         -- rows of map_art_index_part that hold it
  dirty INTEGER NOT NULL,         -- 1 when a row it lists changed since its last build began
  built_at INTEGER NOT NULL       -- when its last build began, ms since the epoch
);

INSERT INTO map_art_index (id, etag, parts, dirty, built_at) VALUES (1, NULL, 0, 1, 0);

-- The body, in parts of at most 500,000 characters: a D1 row holds at most 2 MB, and the index
-- passed 1 MB in December 2026
CREATE TABLE map_art_index_part (
  part INTEGER PRIMARY KEY,       -- order in the body, from 0
  etag TEXT NOT NULL,             -- the build it belongs to
  body TEXT NOT NULL
);

-- Writes at most one row until the next build: the UPDATE changes nothing while it is dirty
CREATE TRIGGER map_art_index_on_art_insert AFTER INSERT ON map_art BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_art_update AFTER UPDATE ON map_art BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_art_delete AFTER DELETE ON map_art BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;

CREATE TRIGGER map_art_index_on_gallery_insert AFTER INSERT ON map_gallery WHEN NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_gallery_update AFTER UPDATE ON map_gallery WHEN OLD.pending = 0 OR NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_gallery_delete AFTER DELETE ON map_gallery WHEN OLD.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;

CREATE TRIGGER map_art_index_on_piece_insert AFTER INSERT ON map_piece WHEN NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_piece_update AFTER UPDATE ON map_piece WHEN OLD.pending = 0 OR NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_piece_delete AFTER DELETE ON map_piece WHEN OLD.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;

CREATE TRIGGER map_art_index_on_place_insert AFTER INSERT ON map_place WHEN NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_place_update AFTER UPDATE ON map_place WHEN OLD.pending = 0 OR NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_place_delete AFTER DELETE ON map_place WHEN OLD.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;

CREATE TRIGGER map_art_index_on_bundle_insert AFTER INSERT ON map_bundle WHEN NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_bundle_update AFTER UPDATE ON map_bundle WHEN OLD.pending = 0 OR NEW.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
CREATE TRIGGER map_art_index_on_bundle_delete AFTER DELETE ON map_bundle WHEN OLD.pending = 0 BEGIN
  UPDATE map_art_index SET dirty = 1 WHERE id = 1 AND dirty = 0;
END;
