/**
 * Unit tests for search/trade-filter.ts
 */

import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { createTrade, plainItem } from '../test-fixtures.js';
import type { Shop, Trade } from '../types.js';
import { createTradeFilter, filterTrade } from './trade-filter.js';

const EMERALD = 'EMERALD';
const EMERALD_LOWER = 'emerald';
const MINECRAFT_OVERWORLD = 'minecraft:overworld';
const EMERALD_BLOCK = 'emerald block';
const COOKED_BEEF_TITLE = 'Cooked beef';
const DIAMOND_TITLE = 'Diamond';

describe('createTradeFilter', () => {
    const trades: Trade[] = [
        createTrade(1, 1, DIAMOND_TITLE, 5),
        createTrade(1, 2, 'Diamond pickaxe', 5),
        { ...createTrade(1, 3, 'Emerald block', 1), item1: plainItem('EMERALD_BLOCK', 1), costText: EMERALD_BLOCK, costName: 'Emerald block' },
        { ...createTrade(1, 4, DIAMOND_TITLE, 5), stock: 0 },
    ];

    test.each([['', ''], ['diamond', ''], ['"diamond"', ''], ['', '"emerald"'], ['pickaxe', 'emerald'], ['zzz', '']])(
        'one filter for many trades gives what filterTrade gives (%j, %j)',
        (want, give) => {
            const filter = createTradeFilter(want, give);
            expect(trades.map(trade => filter(trade))).toEqual(trades.map(trade => filterTrade(trade, want, give)));
        }
    );

    test('can be used again for the next trade', () => {
        const filter = createTradeFilter('"diamond"', '');
        expect(filter(trades[0]!)).toBeDefined();
        expect(filter(trades[1]!)).toBeUndefined();
        expect(filter(trades[0]!)).toBeDefined();
    });
});

describe('filterTrade exact queries', () => {
    const emeraldBlockCost: Trade = { ...createTrade(1, 1, DIAMOND_TITLE, 5), item1: plainItem('EMERALD_BLOCK', 1), costText: EMERALD_BLOCK, costName: 'Emerald block' };
    const emeraldCost: Trade = createTrade(1, 9, DIAMOND_TITLE, 5);

    test('a quoted cost query matches the whole item name only', () => {
        expect(filterTrade(emeraldCost, '', '"emerald"')).toBeDefined();
        expect(filterTrade(emeraldBlockCost, '', '"emerald"')).toBeUndefined();
        expect(filterTrade(emeraldBlockCost, '', 'emerald')).toBeDefined();
    });

    test('a quoted result query matches the whole item name only', () => {
        const pickaxe = createTrade(1, 9, 'Diamond pickaxe', 5);
        expect(filterTrade(emeraldCost, '"diamond"', '')).toBeDefined();
        expect(filterTrade(pickaxe, '"diamond"', '')).toBeUndefined();
    });
});

describe('filterTrade exclusions', () => {
    const sword = createTrade(1, 1, 'Diamond sword', 5);
    const netheriteSword = createTrade(1, 2, 'Netherite sword', 5);
    const blockCost: Trade = { ...createTrade(1, 3, 'Diamond sword', 5), item1: plainItem('EMERALD_BLOCK', 1), costText: EMERALD_BLOCK, costName: 'Emerald block' };

    test('a "-" term leaves out the trades it matches, next to normal terms', () => {
        expect(filterTrade(sword, 'sword -netherite', '')).toBeDefined();
        expect(filterTrade(netheriteSword, 'sword -netherite', '')).toBeUndefined();
    });

    test('only exclusions keep everything else', () => {
        expect(filterTrade(sword, '-netherite', '')).toMatchObject({ matchResult: false });
        expect(filterTrade(netheriteSword, '-netherite', '')).toBeUndefined();
        expect(filterTrade(sword, '-', '')).toBeDefined();
    });

    test('a quoted exclusion matches whole names, as a quoted search does', () => {
        expect(filterTrade(sword, '-"diamond"', '')).toBeDefined();
        expect(filterTrade(sword, '-"diamond sword"', '')).toBeUndefined();
    });

    test('Paying excludes by the cost items', () => {
        expect(filterTrade(sword, '', '-block')).toBeDefined();
        expect(filterTrade(blockCost, '', '-block')).toBeUndefined();
        expect(filterTrade(blockCost, '', '-"emerald"')).toBeDefined();
        expect(filterTrade(sword, 'sword', 'emerald -block')).toMatchObject({ matchCost: true });
    });

    test('a shulker box is left out by the items it holds, as a search finds it by them', () => {
        const box = {
            ...createTrade(1, 4, 'Shulker box', 1),
            shulkerItems: [{ key: 'cooked_beef', name: COOKED_BEEF_TITLE, total: 64 }],
        } as Trade;
        expect(filterTrade(box, '-beef', '')).toBeUndefined();
        expect(filterTrade(box, '-pork', '')).toBeDefined();
    });
});

describe('filterTrade', () => {
    const trade = {
        stock: 10,
        resultText: 'diamond',
        costText: EMERALD_LOWER,
        resultName: 'Diamond',
        resultAmount: 1,
        shulkerItems: undefined
    } as unknown as Trade;

    test('returns null when out of stock', () => {
        const result = filterTrade({ ...trade, stock: 0 }, 'diamond', '');
        expect(result).toBeUndefined();
    });

    test('matches by result text', () => {
        const result = filterTrade(trade, 'diamond', '');
        expect(result).not.toBeUndefined();
        expect(result?.matchResult).toBe(true);
    });

    test('matches by cost text', () => {
        const result = filterTrade(trade, '', 'emerald');
        expect(result).not.toBeUndefined();
        expect(result?.matchCost).toBe(true);
    });

    test('returns null for no match', () => {
        const result = filterTrade(trade, 'iron', '');
        expect(result).toBeUndefined();
    });

    test('matches shulker contents', () => {
        const shulkerTrade = {
            ...trade,
            resultText: 'shulker box',
            shulkerItems: [{ key: 'cooked_beef', name: COOKED_BEEF_TITLE, total: 64 }]
        } as unknown as Trade;
        const result = filterTrade(shulkerTrade, 'cooked_beef', '');
        expect(result).not.toBeUndefined();
        expect(result?.displayName).toBe(COOKED_BEEF_TITLE);
        expect(result?.displayAmount).toBe(64);
    });

    test('returns match when no queries provided', () => {
        const result = filterTrade(trade, '', '');
        expect(result).not.toBeUndefined();
        expect(result?.matchResult).toBeFalsy();
        expect(result?.matchCost).toBeFalsy();
    });

    describe('facts from lore', () => {
        const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
        const protection = processTrade({
            resultItem: {
                type: 'COAL_ORE',
                name: 'Standard Protection Block',
                amount: 1,
                lore: ['§7• §6Will protect 32x32 blocks.', '§8• §6Write §6§o/guide§6 for more informations.'],
            },
            item1: { type: EMERALD, name: '', amount: 1 },
            stock: 3
        }, shop, []);

        test('finds a protection block by its size', () => {
            expect(filterTrade(protection, '32x32', '')?.matchResult).toBe(true);
            expect(filterTrade(protection, '64x64', '')).toBeUndefined();
        });

        test('only matches lore text that states a fact, and not for exact names', () => {
            expect(filterTrade(protection, 'guide', '')).toBeUndefined();
            expect(filterTrade(protection, '"32x32"', '')).toBeUndefined();
        });
    });
});
