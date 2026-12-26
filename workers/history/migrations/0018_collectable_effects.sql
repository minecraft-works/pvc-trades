-- Custom potion effects of a collectable (JSON array of { id, amplifier, duration }, e.g. vote potions)
ALTER TABLE collectable ADD COLUMN effects TEXT NOT NULL DEFAULT '[]';
