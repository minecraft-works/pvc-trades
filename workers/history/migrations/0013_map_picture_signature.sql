-- A colour signature per picture, for the Map Art page's Similar order (ADR-049 section 14,
-- src/map-art/map-art-signature.ts): written by the hourly snapshot job
-- (scripts/history/map-signatures.ts) for every picture without one, served by the history
-- Worker's GET /map-art/signatures. NULL: not computed yet; '': not a picture worth a signature.
ALTER TABLE map_picture ADD COLUMN signature TEXT;

-- The job reads only the pictures still to sign
CREATE INDEX map_picture_unsigned ON map_picture (hash) WHERE signature IS NULL;
