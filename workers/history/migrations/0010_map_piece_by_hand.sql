-- Larger map art pictures a person decided about on the website (ADR-049 section 11): laid out by
-- hand, or removed. A mod's guess never changes them: a report of the same layout keeps the name
-- given by hand, and a report of another layout with any of their maps isn't published.
ALTER TABLE map_piece ADD COLUMN by_hand INTEGER NOT NULL DEFAULT 0;