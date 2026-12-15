/**
 * Unit tests for src/valuation/item-identity.ts
 */
import { describe, expect, test } from 'vitest';

import { TEST_SETTINGS } from '../test-fixtures.js';
import { getItemComponents, getValuationName } from './item-identity.js';

// Base units: blocks counted as their base
const CONVERSIONS = TEST_SETTINGS.blockConversions;

// String constants to avoid duplication
const LORE_GUNPOWDER = '- 64x GUNPOWDER';
const DIAMOND_TITLE = 'Diamond';
const MINECRAFT_EFFICIENCY = 'minecraft:efficiency';

describe('item identity for valuation', () => {
    test('plain items are priced under their display name', () => {
        expect(getValuationName({ type: 'DIAMOND_PICKAXE', name: '', amount: 1 })).toBe('Diamond pickaxe');
    });

    test('enchanted variants get their own sorted enchantment signature', () => {
        const item = { type: 'DIAMOND_PICKAXE', name: '', amount: 1, enchant: { unbreaking: 3, [MINECRAFT_EFFICIENCY]: 5 } };
        expect(getValuationName(item)).toBe('Diamond pickaxe [efficiency 5, unbreaking 3]');
    });

    test('a glint-only enchantment does not split the price key', () => {
        const glowing = { type: 'COAL_ORE', name: 'Standard Protection Block', amount: 1, enchant: { 'minecraft:lure': 1 } };
        const plain = { type: 'COAL_ORE', name: 'Standard Protection Block', amount: 1 };
        expect(getValuationName(glowing)).toBe(getValuationName(plain));
        expect(getValuationName({ type: 'FISHING_ROD', name: '', amount: 1, enchant: { 'minecraft:lure': 2 } })).toBe('Fishing rod [lure 2]');
    });

    test('items whose variant is not in the data cannot be priced', () => {
        expect(getValuationName({ type: 'POTION', name: '', amount: 1, enchant: {} })).toBeUndefined();
        expect(getValuationName({ type: 'ENCHANTED_BOOK', name: '', amount: 1, enchant: {} })).toBeUndefined();
        expect(getValuationName({ type: 'POTION', name: 'Berry Juice', amount: 1 })).toBe('Potion “Berry Juice”');
    });

    test('named bundles cannot be priced (their contents are unknown), plain bundles can', () => {
        expect(getValuationName({ type: 'BLUE_BUNDLE', name: 'Coca-Cola', amount: 1, enchant: {} })).toBeUndefined();
        expect(getValuationName({ type: 'BUNDLE', name: '', amount: 1, enchant: {} })).toBe('Bundle');
    });

    test('filled shulker boxes are broken down into their contents', () => {
        const shulker = { type: 'SHULKER_BOX', name: '', amount: 2, lore: [LORE_GUNPOWDER, LORE_GUNPOWDER, '- 10x SAND'] };
        expect(getItemComponents(shulker, CONVERSIONS)).toEqual([
            { name: 'Gunpowder', amount: 256 },
            { name: 'Sand', amount: 20 },
        ]);
    });
});

describe('renamed items', () => {
    const fakeDiamond = { type: 'DIRT', name: DIAMOND_TITLE, amount: 3 };

    test('a dirt named "Diamond" is priced as renamed dirt, never as Diamond', () => {
        expect(getValuationName(fakeDiamond)).toBe('Dirt “Diamond”');
        expect(getValuationName({ ...fakeDiamond, enchant: { [MINECRAFT_EFFICIENCY]: 1 } })).toBe('Dirt “Diamond” [efficiency 1]');
    });

    test('a name that only repeats the item type is the plain item', () => {
        expect(getValuationName({ type: 'DIAMOND', name: DIAMOND_TITLE, amount: 1 })).toBe(DIAMOND_TITLE);
    });

    test('server and community currencies keep their name, but only on their own item type', () => {
        expect(getValuationName({ type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, enchant: { 'minecraft:loyalty': 10 } })).toBe('Bb coin [loyalty 10]');
        expect(getValuationName({ type: 'ECHO_SHARD', name: 'SoTA', amount: 1, enchant: { 'minecraft:fire_aspect': 10 } })).toBe('Sota [fire aspect 10]');
        expect(getValuationName({ type: 'EMERALD', name: '<<Sponsor Token>>', amount: 1 })).toBe('<<sponsor token>>');
        expect(getValuationName({ type: 'COAL_ORE', name: 'Standard Protection Block', amount: 1 })).toBe('Standard protection block');
        // Mapping rules (trade_conversions.json) give certificates a type of their own
        expect(getValuationName({ type: 'PLAYTIME_CERTIFICATE', name: '', amount: 1 })).toBe('Playtime certificate');
        expect(getValuationName({ type: 'SUNFLOWER', name: 'BB Coin', amount: 1 })).toBe('Sunflower “BB Coin”');
    });
});
