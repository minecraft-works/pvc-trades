import { beforeAll, describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { blockConversionsStore, coreBlocksStore } from '../stores/index.js';
import type { Trade } from '../types.js';
import { getCoreCurrencies } from './currency-graph.js';
import { buildRateTable, describeRateSource, formatRate, getRateUnits } from './rate-table.js';
import { buildValuation } from './valuation.js';

let shopCount = 0;

/**
 * A trade at a shop of its own: a new owner, 100 blocks from the previous shop
 * @param gives - Amount and item type the shop gives
 * @param takes - Amount and item type the shop takes
 * @returns Processed trade
 */
function offer(gives: readonly [number, string], takes: readonly [number, string]): Trade {
    shopCount++;
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: { type: takes[1], name: '', amount: takes[0] },
            stock: 5,
        },
        { shopOwner: `Owner ${shopCount}`, location: `${shopCount * 100}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

const atShops = (count: number, gives: readonly [number, string], takes: readonly [number, string]): Trade[] =>
    Array.from({ length: count }, () => offer(gives, takes));

/**
 * Netherite ingot 144 / 72 Diamond, Diamond 18 / 9 Emerald (so the netherite
 * ingot in emeralds is an estimate), and sunflowers as a server currency
 * that shops only take: they sell diamonds for 8 sunflowers
 * @returns Trades
 */
function market(): Trade[] {
    return [
        ...atShops(3, [1, 'NETHERITE_INGOT'], [16, 'DIAMOND_BLOCK']),
        ...atShops(3, [72, 'DIAMOND'], [1, 'NETHERITE_INGOT']),
        ...atShops(3, [1, 'DIAMOND'], [2, 'EMERALD_BLOCK']),
        ...atShops(3, [9, 'EMERALD'], [1, 'DIAMOND']),
        ...['STONE', 'SAND', 'GRAVEL', 'DIRT', 'GLASS'].map(type => offer([1, type], [1, 'SUNFLOWER'])),
        ...atShops(2, [1, 'DIAMOND'], [8, 'SUNFLOWER']),
    ];
}

beforeAll(() => {
    blockConversionsStore.set({
        'diamond block': { base: 'diamond', multiplier: 9 },
        'emerald block': { base: 'emerald', multiplier: 9 },
    });
    coreBlocksStore.set(['Netherite Ingot', 'Diamond Block', 'Diamond', 'Emerald Block']);
});

describe('rate table', () => {
    test('prices every currency in one unit, most valuable first, core before the others', () => {
        const table = buildRateTable(buildValuation(market()).currencies, 'Diamond', getCoreCurrencies());
        expect(table.core.map(row => [row.currency, row.buy, row.sell, row.isUnit])).toEqual([
            ['Netherite ingot', 144, 72, false],
            ['Diamond', 1, 1, true],
            ['Emerald', 1 / 9, 1 / 18, false],
        ]);
        expect(table.other.map(row => row.currency)).toEqual(['Sunflower']);
    });

    test('Buy is what shops ask for one and Sell what they pay, whichever way the shops list it', () => {
        const { currencies } = buildValuation(market());
        // Shops sell diamonds for 8 sunflowers: they pay 1/8 diamond per sunflower, and no shop sells sunflowers
        expect(buildRateTable(currencies, 'Diamond', getCoreCurrencies()).other[0]).toMatchObject({ currency: 'Sunflower', buy: undefined, sell: 0.125 });
        // In emeralds, the same rows turn round: an emerald is worth less than a diamond
        const inEmerald = buildRateTable(currencies, 'Emerald', getCoreCurrencies());
        expect(inEmerald.core.map(row => row.currency)).toEqual(['Netherite ingot', 'Diamond', 'Emerald']);
        expect(inEmerald.core[0]).toMatchObject({ buy: 2592, sell: 648, via: ['Diamond'] });
        expect(inEmerald.core[1]).toMatchObject({ buy: 18, sell: 9, via: [] });
    });

    test('offers the preferred units that trade, the default first', () => {
        expect(getRateUnits(['Netherite ingot', 'Diamond', 'Emerald', 'Sunflower'])).toEqual(['Diamond', 'Emerald', 'Netherite ingot']);
        expect(getRateUnits(['Emerald', 'Gold ingot'])).toEqual(['Emerald']);
        expect(getRateUnits(['Gold ingot', 'Iron ingot'])).toEqual(['Gold ingot']);
    });

    test('explains estimates and crossed markets', () => {
        expect(describeRateSource({ via: [], crossed: false })).toBe('');
        expect(describeRateSource({ via: ['Diamond', 'Bb coin [loyalty 10]'], crossed: true }))
            .toBe('Estimate: no shop trades these two directly, so the rate goes through Diamond, Bb coin. Some shops pay more than others ask, so both show the middle rate');
    });
});

describe('formatRate', () => {
    test.each([
        [20_736, '20,736'],
        [143.6, '144'],
        [16.25, '16.3'],
        [15.96, '16'],
        [2.287, '2.29'],
        [1.98, '2'],
        [8.5, '8.5'],
        [0.125, '0.13'],
        [1 / 144, '0.0069'],
        [undefined, '\u2014'],
        [Number.NaN, '\u2014'],
    ])('%s reads %s', (value, text) => {
        expect(formatRate(value)).toBe(text);
    });
});
