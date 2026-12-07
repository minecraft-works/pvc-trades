/**
 * Unit tests for src/valuation/item-identity.ts
 */
import { describe, expect, test } from 'vitest';

import { createTrade, setupTestStores } from '../test-fixtures.js';
import { describeItemStack, getItemComponents, getItemName, getItemStackNames, getValuationName, parseShulkerContents, toValuationInput } from './item-identity.js';

// Base units (blocks counted as their base) come from the block conversions store
setupTestStores();

// String constants to avoid duplication
const COOKED_BEEF_TITLE = 'Cooked beef';
const LORE_GUNPOWDER = '- 64x GUNPOWDER';
const DIAMOND_BLOCK_TITLE = 'Diamond Block';
const DIAMOND_TITLE = 'Diamond';
const MINECRAFT_EFFICIENCY = 'minecraft:efficiency';

describe('parseShulkerContents', () => {
    test('parses single item type', () => {
        const lore = [LORE_GUNPOWDER, LORE_GUNPOWDER, LORE_GUNPOWDER];
        const result = parseShulkerContents(lore);
        expect(result.defaultName).toBe('Gunpowder');
        expect(result.defaultTotal).toBe(192);
    });

    test('parses mixed items and returns most common', () => {
        const lore = ['- 64x COOKED_COD', '- 10x COOKED_BEEF'];
        const result = parseShulkerContents(lore);
        expect(result.defaultName).toBe('Cooked cod');
        expect(result.defaultTotal).toBe(64);
    });

    test('includes minority items for search', () => {
        const lore = ['- 64x COOKED_COD', '- 10x COOKED_BEEF'];
        const result = parseShulkerContents(lore);
        const beef = result.items.find(index => index.key === 'cooked_beef');
        expect(beef?.name).toBe(COOKED_BEEF_TITLE);
        expect(beef?.total).toBe(10);
    });

    test('handles empty lore', () => {
        const result = parseShulkerContents([]);
        expect(result.defaultName).toBe('Shulker box');
        expect(result.items.length).toBe(0);
    });

    test('sums up multiple stacks', () => {
        const lore = ['- 64x DIAMOND', '- 64x DIAMOND', '- 32x DIAMOND'];
        const result = parseShulkerContents(lore);
        expect(result.defaultTotal).toBe(160);
    });
});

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
        expect(getItemComponents(shulker)).toEqual([
            { name: 'Gunpowder', amount: 256 },
            { name: 'Sand', amount: 20 },
        ]);
    });

    test('toValuationInput maps a single-content shulker cost to its contents, in base units', () => {
        const trade = {
            ...createTrade(14, 1, DIAMOND_BLOCK_TITLE, 1),
            resultItem: { type: 'DIAMOND_BLOCK', name: '', amount: 14 },
            item1: { type: 'SHULKER_BOX', name: '', amount: 1, lore: [LORE_GUNPOWDER, LORE_GUNPOWDER] },
        };
        expect(toValuationInput(trade)).toMatchObject({
            resultName: DIAMOND_TITLE, resultAmount: 126, item1Name: 'Gunpowder', costAmount: 128,
        });
    });

    test('toValuationInput skips trades that cannot be attributed to one item', () => {
        const potionTrade = { ...createTrade(1, 5, 'Potion', 1), resultItem: { type: 'POTION', name: '', amount: 1 } };
        const mixedShulker = { ...createTrade(1, 5, 'Gunpowder', 1), resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: [LORE_GUNPOWDER, '- 10x SAND'] } };
        expect(toValuationInput(potionTrade)).toBeUndefined();
        expect(toValuationInput(mixedShulker)).toBeUndefined();
    });
});

describe('renamed items', () => {
    const fakeDiamond = { type: 'DIRT', name: DIAMOND_TITLE, amount: 3 };

    test('a dirt named "Diamond" is priced and shown as renamed dirt, never as Diamond', () => {
        expect(getValuationName(fakeDiamond)).toBe('Dirt “Diamond”');
        expect(describeItemStack(fakeDiamond)).toEqual({ amount: 3, name: 'Dirt “Diamond”' });
        expect(getItemStackNames(fakeDiamond)).toEqual(['Dirt “Diamond”']);
        expect(getValuationName({ ...fakeDiamond, enchant: { [MINECRAFT_EFFICIENCY]: 1 } })).toBe('Dirt “Diamond” [efficiency 1]');
    });

    test('a name that only repeats the item type is the plain item', () => {
        expect(getValuationName({ type: 'DIAMOND', name: DIAMOND_TITLE, amount: 1 })).toBe(DIAMOND_TITLE);
        expect(getItemName({ type: 'DIAMOND_BLOCK', name: ' diamond BLOCK ', amount: 1 })).toBe('Diamond block');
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

    test('filled shulker boxes and bundles keep their labels', () => {
        const box = { type: 'SHULKER_BOX', name: 'mending', amount: 1, lore: ['- 1x ENCHANTED_BOOK'] };
        expect(describeItemStack(box)).toEqual({ amount: 1, name: 'Enchanted book “mending”' });
        expect(getItemStackNames(box)).toEqual(['Mending', 'Enchanted book']);
        expect(describeItemStack({ type: 'BLUE_BUNDLE', name: 'Coca-Cola', amount: 1 }).name).toBe('Blue bundle “Coca-Cola”');
    });

    test('a renamed item is not pooled with the real item on either side of a trade', () => {
        const base = createTrade(1, 1, DIAMOND_TITLE, 1);
        const paidInFakes = toValuationInput({ ...base, resultItem: { type: 'GUNPOWDER', name: '', amount: 1 }, item1: fakeDiamond });
        const soldFake = toValuationInput({ ...base, resultItem: fakeDiamond, item1: { type: 'EMERALD', name: '', amount: 1 } });
        expect(paidInFakes).toMatchObject({ costName: 'Dirt “Diamond”', item1Name: 'Dirt “Diamond”' });
        expect(soldFake).toMatchObject({ resultName: 'Dirt “Diamond”' });
    });
});
