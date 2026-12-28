import { describe, expect, test } from 'vitest';

import { isGearType, isPotionType, serverItemReasons } from './server-items.js';

const poop = { type: 'BROWN_DYE', lore: ['\u00A75Pray to our only lord N\u00A75\u00A7ke\u00A75rchius'], enchant: { 'minecraft:vanishing_curse': 1 } };

describe('serverItemReasons', () => {
    test('lore, a glint on an item that can\'t be enchanted and a level above the game\'s make an item the server\'s', () => {
        expect(serverItemReasons(poop)).toEqual(['lore', 'glint']);
        expect(serverItemReasons({ type: 'PAPER', enchant: { 'minecraft:infinity': 69 } })).toEqual(['glint', 'over-max']);
        expect(serverItemReasons({ type: 'NETHERITE_SWORD', enchant: { 'minecraft:sharpness': 10 } })).toEqual(['over-max']);
        // A plain book is enchanted as an enchanted book: Efficiency on a book is a certificate's glint
        expect(serverItemReasons({ type: 'BOOK', enchant: { efficiency: 1 } })).toEqual(['glint']);
        expect(serverItemReasons({ type: 'dragon_egg' })).toEqual(['rare']);
        expect(serverItemReasons({ type: 'LINGERING_POTION', effects: [{ id: 'minecraft:haste', amplifier: 0, duration: 60 }] })).toEqual(['effects']);
    });

    test('a plain or renamed item, real enchantments on gear, blank lore, boxes of items and maps are not', () => {
        expect(serverItemReasons({ type: 'BROWN_DYE' })).toEqual([]);
        expect(serverItemReasons({ type: 'POTION', effects: [] })).toEqual([]);
        expect(serverItemReasons({ type: 'STICK', effects: [{ id: 'minecraft:haste', amplifier: 0, duration: 60 }] })).toEqual([]);
        expect(serverItemReasons({ type: 'DIAMOND_SWORD', enchant: { 'minecraft:sharpness': 5 } })).toEqual([]);
        expect(serverItemReasons({ type: 'DIRT', lore: ['\u00A7r', ' '] })).toEqual([]);
        expect(serverItemReasons({ ...poop, type: 'RED_SHULKER_BOX' })).toEqual([]);
        expect(serverItemReasons({ ...poop, type: 'FILLED_MAP' })).toEqual([]);
    });

    test('gear is armour, weapons and tools, in any case', () => {
        expect(isGearType('NETHERITE_HELMET') && isGearType('bow') && isGearType('IRON_SPEAR')).toBe(true);
        expect(isGearType('BOOK')).toBe(false);
    });

    test('potions are potion, splash potion and lingering potion, in any case', () => {
        expect(isPotionType('POTION') && isPotionType('splash_potion') && isPotionType('LINGERING_POTION')).toBe(true);
        expect(isPotionType('TIPPED_ARROW')).toBe(false);
    });
});
