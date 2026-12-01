import { describe, expect, test } from 'vitest';

import { processTrade } from './library.js';
import { createTrade, namedBoxRecipe } from './test-fixtures.js';
import { getTradeKey, rememberTradeKeys } from './trade-key.js';
import type { Shop, Trade } from './types.js';

const EMERALD_LOWER = 'emerald';
const OVERWORLD = 'overworld';
const THE_NETHER = 'the_nether';
const MINECRAFT_OVERWORLD = 'minecraft:overworld';
const DIAMOND_LOWER = 'diamond';
const GOLD_INGOT = 'gold ingot';
const DIAMOND_TITLE = 'Diamond';

// Helper: 3 diamonds sold for one shulker box filled with `content`
const diamondsForShulkerOf = (content: string): Trade => ({
    ...createTrade(3, 1, DIAMOND_TITLE, 41),
    item1: { type: 'SHULKER_BOX', name: '', amount: 1, lore: [`- 64x ${content}`] },
    costName: 'Shulker box',
});

describe('getTradeKey', () => {
    test('generates key from trade coordinates and items', () => {
        const trade = {
            x: 100,
            y: 64,
            z: -200,
            world: OVERWORLD,
            costName: DIAMOND_LOWER,
            resultName: EMERALD_LOWER
        };
        expect(getTradeKey(trade)).toBe('100,64,-200,overworld,emerald,diamond');
    });

    test('different coordinates produce different keys', () => {
        const trade1 = { x: 100, y: 64, z: 200, world: OVERWORLD, costName: DIAMOND_LOWER, resultName: EMERALD_LOWER };
        const trade2 = { x: 101, y: 64, z: 200, world: OVERWORLD, costName: DIAMOND_LOWER, resultName: EMERALD_LOWER };
        expect(getTradeKey(trade1)).not.toBe(getTradeKey(trade2));
    });

    test('different worlds produce different keys', () => {
        const trade1 = { x: 100, y: 64, z: 200, world: OVERWORLD, costName: DIAMOND_LOWER, resultName: EMERALD_LOWER };
        const trade2 = { x: 100, y: 64, z: 200, world: THE_NETHER, costName: DIAMOND_LOWER, resultName: EMERALD_LOWER };
        expect(getTradeKey(trade1)).not.toBe(getTradeKey(trade2));
    });

    test('different items produce different keys', () => {
        const trade1 = { x: 100, y: 64, z: 200, world: OVERWORLD, costName: DIAMOND_LOWER, resultName: EMERALD_LOWER };
        const trade2 = { x: 100, y: 64, z: 200, world: OVERWORLD, costName: GOLD_INGOT, resultName: EMERALD_LOWER };
        expect(getTradeKey(trade1)).not.toBe(getTradeKey(trade2));
    });

    test('same trade produces same key', () => {
        const trade = { x: 100, y: 64, z: 200, world: OVERWORLD, costName: DIAMOND_LOWER, resultName: EMERALD_LOWER };
        expect(getTradeKey(trade)).toBe(getTradeKey(trade));
    });

    test('handles negative coordinates for trade key', () => {
        const trade = { x: -100, y: 64, z: -200, world: OVERWORLD, costName: DIAMOND_LOWER, resultName: EMERALD_LOWER };
        expect(getTradeKey(trade)).toBe('-100,64,-200,overworld,emerald,diamond');
    });

    test('handles item names with spaces', () => {
        const trade = { x: 100, y: 64, z: 200, world: OVERWORLD, costName: GOLD_INGOT, resultName: 'iron block' };
        expect(getTradeKey(trade)).toBe(`100,64,200,overworld,iron block,${GOLD_INGOT}`);
    });

    test('trades at one shop that differ only in shulker contents get different keys', () => {
        const keys = ['COBBLESTONE', 'STONE', 'SAND'].map(content => getTradeKey(diamondsForShulkerOf(content)));
        expect(new Set(keys).size).toBe(3);
        // Readable prefix is kept for selectors and debugging
        expect(keys[0]).toMatch(/^0,0,0,overworld,Diamond,Shulker box\|3:1#/);
    });

    test('trades at one shop that differ only in amounts get different keys', () => {
        expect(getTradeKey(createTrade(1, 5, DIAMOND_TITLE, 5))).not.toBe(getTradeKey(createTrade(2, 9, DIAMOND_TITLE, 5)));
        expect(getTradeKey(createTrade(1, 5, DIAMOND_TITLE, 5))).toBe(getTradeKey(createTrade(1, 5, DIAMOND_TITLE, 99)));
    });

    test('identical shulker boxes the seller named differently get different keys', () => {
        const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
        const books = ['mending', 'silk touch', 'sweeping edge iii'].map(name => processTrade(namedBoxRecipe(name, ['- 1x ENCHANTED_BOOK']), shop, []));
        expect(new Set(books.map(getTradeKey)).size).toBe(3);
    });
});

describe('rememberTradeKeys', () => {
    test('makes getTradeKey return the remembered key of that trade object only', () => {
        const trade = createTrade(3, 1, DIAMOND_TITLE, 41);
        const twin = { ...trade };
        rememberTradeKeys([trade], ['remembered']);
        expect(getTradeKey(trade)).toBe('remembered');
        expect(getTradeKey(twin)).not.toBe('remembered');
    });
});
