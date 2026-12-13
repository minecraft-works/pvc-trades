-- Groups of map art made by hand for the Map Art page's Similar order (ADR-049 section 15): a
-- trusted player drags photos into a group, out of the automatic ones. Written by the sync
-- Worker (POST /map-art/groups, DELETE /map-art/groups/<id>: workers/sync/map-art-groups.ts),
-- served by the history Worker (GET /map-art/groups). A photo is in the group most of its maps
-- are in; a map in no group is grouped automatically, by colour.
CREATE TABLE map_group (
  id TEXT PRIMARY KEY,            -- chosen by the browser that made it
  account TEXT NOT NULL,          -- who made it
  created_at INTEGER NOT NULL     -- ms since the epoch
);

CREATE TABLE map_group_member (
  map TEXT PRIMARY KEY,           -- a picture's hash: each map is in one group at most
  group_id TEXT NOT NULL REFERENCES map_group(id),
  account TEXT NOT NULL,          -- who put it there
  at INTEGER NOT NULL             -- ms since the epoch
);

CREATE INDEX map_group_member_group ON map_group_member (group_id);

-- Every change, never deleted: what people put together and took apart, to learn the automatic
-- grouping from later. to_group NULL: back to automatic (moved out, or its group was ungrouped)
CREATE TABLE map_group_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,            -- ms since the epoch
  account TEXT NOT NULL,
  map TEXT NOT NULL,
  from_group TEXT,                -- NULL: it was grouped automatically
  to_group TEXT,
  action TEXT NOT NULL            -- 'move' or 'ungroup'
);
