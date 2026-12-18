/**
 * Unit tests for search/trade-filter.ts
 */

import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { createTrade, plainItem } from '../test-fixtures.js';
import type { Shop, Trade } from '../types.js';
import { toExactQuery } from './query.js';
import { createTradeFilter, exactResultName, filterTrade } from './trade-filter.js';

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

describe('exactResultName', () => {
    const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
    const diamonds = { type: 'DIAMOND', name: '', amount: 2 };

    test.each([
        ['a named bundle', { type: 'BUNDLE', name: 'Deck of Cards', amount: 1 }, 'Deck of Cards'],
        ['a renamed item', { type: 'DIRT', name: 'Diamond', amount: 1 }, 'Diamond'],
        ['a plain item', { type: 'COOKED_BEEF', name: '', amount: 1 }, COOKED_BEEF_TITLE],
        ['a name in double quotes, which a query can\u2019t hold', { type: 'BUNDLE', name: '"Bro I am 6\'3"', amount: 1 }, '"Bro I am 6\'3"'],
    ])('%s is found by its exact name', (_kind, resultItem, name) => {
        const trade = processTrade({ resultItem, item1: diamonds, stock: 1 }, shop, []);
        expect(exactResultName(trade)).toBe(name);
        expect(filterTrade(trade, toExactQuery(exactResultName(trade)), '')).toBeDefined();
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

    describe('enchantments', () => {
        const shop: Shop = { location: '0, 0, 0', world: MINECRAFT_OVERWORLD, recipes: [] };
        const elytraEnchants = { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 };
        const elytra = processTrade({
            resultItem: { type: 'ELYTRA', name: '', amount: 1, enchant: elytraEnchants },
            item1: { type: 'DIAMOND', name: '', amount: 20 },
            stock: 2
        }, shop, []);
        const paidWithElytra = processTrade({
            resultItem: { type: 'DIAMOND', name: '', amount: 30 },
            item1: { type: 'ELYTRA', name: '', amount: 1, enchant: elytraEnchants },
            stock: 2
        }, shop, []);
        const coin = processTrade({
            resultItem: { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, enchant: { 'minecraft:loyalty': 10 } },
            item1: { type: 'DIAMOND', name: '', amount: 1 },
            stock: 2
        }, shop, []);

        test.each(['mending', 'unbreaking 3', 'unbreaking iii', 'elytra mending', 'mending elytra'])('finds an enchanted elytra by %j', (query) => {
            expect(filterTrade(elytra, query, '')?.matchResult).toBe(true);
        });

        test('does not find a level it lacks, or other items', () => {
            expect(filterTrade(elytra, 'unbreaking 2', '')).toBeUndefined();
            expect(filterTrade(elytra, 'diamond mending', '')).toBeUndefined();
            expect(filterTrade(elytra, '"mending"', '')).toBeUndefined();
        });

        test('tells which enchantments the query found', () => {
            expect(filterTrade(elytra, 'elytra unbreaking 3', '')?.resultEnchantMatches).toEqual(['unbreaking']);
            expect(filterTrade(elytra, 'elytra', '')?.resultEnchantMatches).toBeUndefined();
        });

        test('the Paying search finds enchantments of what is paid', () => {
            const result = filterTrade(paidWithElytra, '', 'elytra mending');
            expect(result?.matchCost).toBe(true);
            expect(result?.costEnchantMatches).toEqual(['mending']);
            expect(filterTrade(paidWithElytra, '', 'unbreaking iii')?.costEnchantMatches).toEqual(['unbreaking']);
        });

        test('a "-" term leaves out trades by their enchantments too', () => {
            expect(filterTrade(elytra, '-mending', '')).toBeUndefined();
            expect(filterTrade(elytra, 'elytra -efficiency', '')).toBeDefined();
            expect(filterTrade(paidWithElytra, '', '-mending')).toBeUndefined();
            expect(filterTrade(coin, '-mending', '')).toBeDefined();
        });

        describe('a level only finds that level of the enchantment named before it', () => {
            const pickaxe = { type: 'DIAMOND_PICKAXE', name: '', amount: 1, enchant: { 'minecraft:efficiency': 5, 'minecraft:mending': 1, 'minecraft:unbreaking': 3 } };
            const boots = { type: 'DIAMOND_BOOTS', name: '', amount: 1, enchant: { 'minecraft:depth_strider': 4, 'minecraft:protection': 5, 'minecraft:unbreaking': 3 } };
            const wings = { type: 'ELYTRA', name: '', amount: 1, enchant: { 'minecraft:mending': 1, 'minecraft:protection': 3, 'minecraft:unbreaking': 5 } };
            const sword = { type: 'NETHERITE_SWORD', name: '', amount: 1, enchant: { 'minecraft:sharpness': 10 } };
            const diamonds = { type: 'DIAMOND', name: '', amount: 9 };
            const cases = [
                ['unbreaking i', pickaxe],
                ['protection ii', boots],
                ['sharpness 1', sword],
                ['efficiency 1', pickaxe],
                ['unbreaking 3', wings],
                ['protection 4', boots],
            ] as const;

            test.each(cases)('%j does not find the wrong level, Buying or Paying', (query, gear) => {
                const sold = processTrade({ resultItem: gear, item1: diamonds, stock: 1 }, shop, []);
                const bought = processTrade({ resultItem: diamonds, item1: gear, stock: 1 }, shop, []);
                expect(filterTrade(sold, query, '')).toBeUndefined();
                expect(filterTrade(bought, '', query)).toBeUndefined();
            });

            test.each([['unbreaking v', wings], ['sharpness 10', sword], ['protection 5', boots], ['efficiency 5', pickaxe]] as const)(
                '%j finds that exact level, Buying and Paying', (query, gear) => {
                    const sold = processTrade({ resultItem: gear, item1: diamonds, stock: 1 }, shop, []);
                    const bought = processTrade({ resultItem: diamonds, item1: gear, stock: 1 }, shop, []);
                    expect(filterTrade(sold, query, '')?.resultEnchantMatches).toHaveLength(1);
                    expect(filterTrade(bought, '', query)?.costEnchantMatches).toHaveLength(1);
                }
            );
        });

        test('ignores the glint of a custom item', () => {
            expect(filterTrade(coin, 'loyalty', '')).toBeUndefined();
        });
    });
});
