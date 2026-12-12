-- Serving a picture (GET /map-art/<hash>) checks that a published row uses it; map_art's primary
-- key starts with the shop's place, so that check scanned the table on every picture
CREATE INDEX map_art_hash ON map_art (hash);