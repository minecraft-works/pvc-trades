/**
 * Unit tests for library.ts (trade processing)
 */

import { describe, expect, test } from 'vitest';

import type { MappingRule } from './data-loader/mapping-rules.js';
import { getResultTitle } from './formatting.js';
import { applyMapping, enchantsMatch, isTradable, parseLocation, processTrade } from './library.js';
import { filterTrade } from './search/trade-filter.js';
import { bundleRecipe, createTrade, namedBoxRecipe } from './test-fixtures.js';
import { formatTradeCost } from './trade-cost.js';
import { getTradeKey } from './trade-key.js';
import type { Item, Recipe, Shop } from './types.js';

const EMERALD = 'EMERALD';
const DIAMOND = 'DIAMOND';
const MINECRAFT_OVERWORLD = 'minecraft:overworld';
const VOTES_CERTIFICATE = '50 Votes Certificate';
const LORE_GUNPOWDER = '- 64x GUNPOWDER';
const EMERALD_TITLE = 'Emerald';
const MINECRAFT_EFFICIENCY = 'minecraft:efficiency';
const VOTE_DIAMOND_TYPE = 'Vote Diamond';
const DIAMOND_TITLE = 'Diamond';

describe('enchantsMatch', () => {
    test('exact enchant match', () => {
        expect(enchantsMatch({ 'minecraft:efficiency': 1 }, { 'minecraft:efficiency': 1 })).toBe(true);
    });

    test('enchant level mismatch', () => {
        expect(enchantsMatch({ 'minecraft:efficiency': 2 }, { 'minecraft:efficiency': 1 })).toBe(false);
    });

    test('undefined item enchants', () => {
        expect(enchantsMatch(undefined, { 'minecraft:efficiency': 1 })).toBe(false);
    });

    test('undefined rule enchants', () => {
        expect(enchantsMatch({ 'minecraft:efficiency': 1 }, undefined)).toBe(false);
    });

    test('multiple enchants all match', () => {
        const item = { 'minecraft:efficiency': 1, 'minecraft:mending': 1 };
        const rule = { 'minecraft:efficiency': 1, 'minecraft:mending': 1 };
        expect(enchantsMatch(item, rule)).toBe(true);
    });

    test('multiple enchants one mismatch', () => {
        const item = { 'minecraft:efficiency': 1, 'minecraft:mending': 1 };
        const rule = { 'minecraft:efficiency': 1, 'minecraft:mending': 2 };
        expect(enchantsMatch(item, rule)).toBe(false);
    });

    test('item has extra enchants beyond rule', () => {
        const item = { 'minecraft:efficiency': 1, 'minecraft:mending': 1, 'minecraft:unbreaking': 3 };
        const rule = { 'minecraft:efficiency': 1, 'minecraft:mending': 1 };
        expect(enchantsMatch(item, rule)).toBe(true);
    });

    test('item missing enchant from rule', () => {
        const item = { 'minecraft:efficiency': 1 };
        const rule = { 'minecraft:efficiency': 1, 'minecraft:mending': 1 };
        expect(enchantsMatch(item, rule)).toBe(false);
    });
});

describe('applyMapping', () => {
    test('maps vote diamond correctly', () => {
        const rules: MappingRule[] = [{ item: DIAMOND, originalName: VOTES_CERTIFICATE, enchant: { [MINECRAFT_EFFICIENCY]: 1 }, customName: 'VOTE_DIAMOND' }];
        const item: Item = { type: DIAMOND, name: VOTES_CERTIFICATE, amount: 1, enchant: { [MINECRAFT_EFFICIENCY]: 1 } };
        const result = applyMapping(item, rules);
        expect(result?.type).toBe('VOTE_DIAMOND');
        expect(result?.name).toBe('');
    });

    test('does not map without matching enchant', () => {
        const rules: MappingRule[] = [{ item: DIAMOND, originalName: VOTES_CERTIFICATE, enchant: { [MINECRAFT_EFFICIENCY]: 1 }, customName: 'VOTE_DIAMOND' }];
        const item: Item = { type: DIAMOND, name: VOTES_CERTIFICATE, amount: 1, enchant: {} };
        const result = applyMapping(item, rules);
        expect(result?.type).toBe(DIAMOND);
    });

    test('does not map without matching name', () => {
        const rules: MappingRule[] = [{ item: DIAMOND, originalName: VOTES_CERTIFICATE, enchant: { [MINECRAFT_EFFICIENCY]: 1 }, customName: 'VOTE_DIAMOND' }];
        const item: Item = { type: DIAMOND, name: 'Other Name', amount: 1, enchant: { [MINECRAFT_EFFICIENCY]: 1 } };
        const result = applyMapping(item, rules);
        expect(result?.type).toBe(DIAMOND);
    });

    test('handles undefined item', () => {
        expect(applyMapping(undefined, [])).toBeUndefined();
    });

    test('handles minecraft: prefix in type', () => {
        const rules: MappingRule[] = [{ item: 'DIAMOND', originalName: 'Test', customName: 'TEST_ITEM' }];
        const item: Item = { type: 'minecraft:diamond', name: 'Test', amount: 1, enchant: {} };
        const result = applyMapping(item, rules);
        expect(result?.type).toBe('TEST_ITEM');
    });
});

describe('parseLocation', () => {
    test('parses comma-separated coordinates', () => {
        const result = parseLocation('100, 64, -200');
        expect(result.x).toBe(100);
        expect(result.y).toBe(64);
        expect(result.z).toBe(-200);
    });

    test('handles floats', () => {
        const result = parseLocation('100.5, 64.2, -200.8');
        expect(result.x).toBeCloseTo(100.5);
        expect(result.y).toBeCloseTo(64.2);
        expect(result.z).toBeCloseTo(-200.8);
    });

    test('handles missing values', () => {
        const result = parseLocation('100');
        expect(result.x).toBe(100);
        expect(result.y).toBe(0);
        expect(result.z).toBe(0);
    });
});

describe('isTradable', () => {
    test('needs stock and room in the chest (ADR-038)', () => {
        expect(isTradable({ stock: 3 })).toBe(true);
        expect(isTradable({ stock: 0 })).toBe(false);
        expect(isTradable({ stock: 3, chestFull: true })).toBe(false);
    });
});

describe('processTrade', () => {
    test('processes basic trade', () => {
        const recipe: Recipe = {
            resultItem: { type: DIAMOND, name: '', amount: 1 },
            item1: { type: EMERALD, name: '', amount: 10 },
            item2: undefined,
            stock: 5
        };
        const shop: Shop = { location: '100, 64, -200', world: MINECRAFT_OVERWORLD, recipes: [] };
        const trade = processTrade(recipe, shop, []);
        expect(trade.resultName).toBe(DIAMOND_TITLE);
        expect(trade.costName).toBe(EMERALD_TITLE);
        expect(trade.displayStock).toBe(5);
        expect(trade.x).toBe(100);
    });

    test('keeps the shop name and owner, dropping blank ones', () => {
        const recipe: Recipe = {
            resultItem: { type: DIAMOND, name: '', amount: 1 },
            item1: { type: EMERALD, name: '', amount: 10 },
            stock: 5
        };
        const named = processTrade(recipe, { shopName: ' End Item Vendor ', shopOwner: '.player1', location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] }, []);
        expect(named.shopName).toBe('End Item Vendor');
        expect(named.shopOwner).toBe('.player1');

        const blank = processTrade(recipe, { shopName: '  ', location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] }, []);
        expect(blank.shopName).toBeUndefined();
        expect(blank.shopOwner).toBeUndefined();
    });

    test('applies mapping rules', () => {
        const recipe: Recipe = {
            resultItem: { type: DIAMOND, name: VOTE_DIAMOND_TYPE, amount: 1 },
            item1: { type: EMERALD, name: '', amount: 5 },
            item2: undefined,
            stock: 1
        };
        const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
        const rules: MappingRule[] = [
            { item: DIAMOND, originalName: 'Vote Diamond', customName: 'VOTE_DIAMOND' }
        ];
        const trade = processTrade(recipe, shop, rules);
        expect(trade.resultItem.type).toBe('VOTE_DIAMOND');
    });

    test('processes shulker trade', () => {
        const recipe: Recipe = {
            resultItem: {
                type: 'WHITE_SHULKER_BOX',
                name: '',
                amount: 1,
                lore: [LORE_GUNPOWDER, LORE_GUNPOWDER]
            },
            item1: { type: 'EMERALD_BLOCK', name: '', amount: 1 },
            item2: undefined,
            stock: 3
        };
        const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
        const trade = processTrade(recipe, shop, []);
        expect(trade.resultName).toBe('Gunpowder');
        expect(trade.resultAmount).toBe(128);
        expect(trade.displayStock).toBe(384);
    });

    describe('seller-named shulker boxes', () => {
        const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
        const mendingBooks = processTrade(namedBoxRecipe('mending', ['- 1x ENCHANTED_BOOK']), shop, []);

        test('keep the item name and carry the seller name as a label', () => {
            expect(mendingBooks.resultName).toBe('Enchanted book');
            expect(mendingBooks.resultLabel).toBe('mending');
        });

        test('can be found by their label, also with an exact query', () => {
            expect(filterTrade(mendingBooks, 'mending', '')).toBeDefined();
            expect(filterTrade(mendingBooks, '"mending"', '')).toBeDefined();
            expect(filterTrade(mendingBooks, 'silk touch', '')).toBeUndefined();
        });

        test('skip names that only repeat the contents or the box type', () => {
            expect(processTrade(namedBoxRecipe('Sand', [LORE_GUNPOWDER.replace('GUNPOWDER', 'SAND')]), shop, []).resultLabel).toBeUndefined();
            expect(processTrade(namedBoxRecipe('shulker box', [LORE_GUNPOWDER]), shop, []).resultLabel).toBeUndefined();
        });

        test('show their label in the cost column', () => {
            const paidWithBooks = { ...createTrade(1, 1, DIAMOND_TITLE, 1), item1: { type: 'SHULKER_BOX', name: 'silk touch', amount: 1, lore: ['- 1x ENCHANTED_BOOK'] } };
            expect(formatTradeCost(paidWithBooks)).toBe('1× Enchanted book “silk touch”');
            expect(filterTrade(paidWithBooks, '', '"silk touch"')).toBeDefined();
        });
    });

    describe('seller-named bundles', () => {
        const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
        const cocaCola = processTrade(bundleRecipe('BLUE_BUNDLE', 'Coca-Cola'), shop, []);

        test('show as a bundle with the seller name as a label', () => {
            expect(cocaCola.resultName).toBe('Blue bundle');
            expect(cocaCola.resultLabel).toBe('Coca-Cola');
        });

        test('can be found as a bundle and by their name', () => {
            expect(filterTrade(cocaCola, 'bundle', '')).toBeDefined();
            expect(filterTrade(cocaCola, 'coca', '')).toBeDefined();
        });

        test('an unnamed bundle is just a bundle', () => {
            const plain = processTrade(bundleRecipe('BUNDLE', ''), shop, []);
            expect(plain.resultName).toBe('Bundle');
            expect(plain.resultLabel).toBeUndefined();
        });

        test('show their label in the cost column', () => {
            const paidWithArt = { ...createTrade(1, 1, DIAMOND_TITLE, 1), item1: { type: 'BUNDLE', name: 'Galaxy', amount: 1 } };
            expect(formatTradeCost(paidWithArt)).toBe('1× Bundle “Galaxy”');
            expect(filterTrade(paidWithArt, '', '"galaxy"')).toBeDefined();
        });
    });

    describe('renamed items', () => {
        const shop: Shop = { location: '100, 64, -200', world: MINECRAFT_OVERWORLD, recipes: [] };
        const fake = processTrade(dirtNamed(DIAMOND_TITLE), shop, []);

        test('show as their type with the seller name, though the trade key keeps the name', () => {
            expect(getResultTitle(fake)).toBe('Dirt “Diamond”');
            expect(fake).toMatchObject({ resultName: DIAMOND_TITLE, resultTypeName: 'Dirt', resultLabel: DIAMOND_TITLE });
            expect(getTradeKey(fake)).toBe('100,64,-200,overworld,Diamond,Emerald|1:10');
        });

        test('are found by their name and by their type', () => {
            expect(filterTrade(fake, 'diamond', '')).toBeDefined();
            expect(filterTrade(fake, 'dirt', '')).toBeDefined();
        });

        test('a name that only repeats the type, or a currency\'s name, is no renaming', () => {
            expect(getResultTitle(processTrade(dirtNamed('dirt'), shop, []))).toBe('Dirt');
            const coin = processTrade({ ...dirtNamed('BB Coin'), resultItem: { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1 } }, shop, []);
            expect(coin.resultTypeName).toBeUndefined();
            expect(getResultTitle(coin)).toBe('Bb coin');
        });
    });
});

/**
 * A recipe selling one dirt renamed by the seller for 10 emeralds
 * @param name - The dirt's name
 * @returns The recipe
 */
function dirtNamed(name: string): Recipe {
    return { resultItem: { name, type: 'DIRT', amount: 1 }, item1: { type: EMERALD, name: '', amount: 10 }, stock: 5 };
}
