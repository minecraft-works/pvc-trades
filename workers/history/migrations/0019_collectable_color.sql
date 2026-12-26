-- Potion liquid RGB colour (0..16777215), -1 for items without a potion tint
ALTER TABLE collectable ADD COLUMN color INTEGER NOT NULL DEFAULT -1;
