import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { CollectablesIndexSchema, CollectablesReportSchema, isGearType, isPotionType, parseCollectablesIndex, serverItemReasons } from './collectables.js';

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

describe('POST /collectables', () => {
    test('items with their lore and enchantments; a hung one says where', () => {
        const report = { items: [{ ...poop, name: 'Nerchius Poop', seen: { x: 812, y: 70, z: -1204, world: 'overworld' } }, { type: 'PAPER', enchant: { 'minecraft:infinity': 69 } }] };
        expect(v.safeParse(CollectablesReportSchema, report).output).toEqual({
            items: [
                { ...report.items[0], effects: [] },
                { type: 'PAPER', name: '', lore: [], enchant: { 'minecraft:infinity': 69 }, effects: [] },
            ],
        });
    });

    test('no items, too many, a type the feed doesn\'t write, an enchantment without its namespace or too much lore is refused', () => {
        const item = { type: 'PAPER' };
        for (const report of [
            { items: [] },
            { items: Array.from({ length: 11 }, () => item) },
            { items: [{ type: 'paper' }] },
            { items: [{ type: 'PAPER', enchant: { infinity: 69 } }] },
            { items: [{ type: 'PAPER', lore: Array.from({ length: 17 }, () => 'a') }] },
            { items: [{ type: 'PAPER', lore: ['a'.repeat(257)] }] },
            { items: [{ type: 'PAPER', seen: { x: 1, y: 500, z: 1, world: 'overworld' } }] },
            { items: [{ type: 'POTION', effects: [{ id: 'haste', amplifier: 0, duration: 60 }] }] },
            { items: [{ type: 'POTION', effects: [{ id: 'minecraft:haste', amplifier: 256, duration: 60 }] }] },
            { items: [{ type: 'POTION', effects: [{ id: 'minecraft:haste', amplifier: 0, duration: -2 }] }] },
            { items: [{ type: 'POTION', effects: Array.from({ length: 17 }, () => ({ id: 'minecraft:haste', amplifier: 0, duration: 60 })) }] },
        ]) {
            expect(v.safeParse(CollectablesReportSchema, report).success).toBe(false);
        }
    });
});

describe('GET /collectables', () => {
    test('the published items with their places, and nothing else', () => {
        const index = { v: 1, items: [{ type: 'PAPER', name: 'Lux', first: 1, last: 2, places: [{ x: 1, y: 64, z: 2, world: 'the_nether' }] }] };
        expect(parseCollectablesIndex(index)?.items[0]).toEqual({ type: 'PAPER', name: 'Lux', lore: [], enchant: {}, effects: [], first: 1, last: 2, places: [{ x: 1, y: 64, z: 2, world: 'the_nether' }] });
        expect(parseCollectablesIndex({ ...index, v: 2 })).toBeUndefined();
        expect(v.safeParse(CollectablesIndexSchema, { v: 1 }).success).toBe(false);
    });
});
