import { beforeAll, describe, expect, test } from 'vitest';

import { DEFAULT_CONFIG } from '../app-config.js';
import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import { type CurrencyGraph, getCoreCurrencies, type Quote } from './currency-graph.js';
import {
    calculateEquivalents, describeAnswer, describeEquivalent, describeRateSource, type Equivalents,
    formatEquivalent, listRateCurrencies, pickSource, type RateQuestion,
} from './rate-calculator.js';
import { buildValuation } from './valuation.js';
import type { ValuationSettings } from './valuation-settings.js';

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

const CORE_BLOCKS = ['Netherite Ingot', 'Diamond Block', 'Diamond', 'Emerald Block'];

let graph: CurrencyGraph;

/**
 * Every row as [currency, value as shown, ≈]
 * @param question - Source, amount and side
 * @returns Core and other rows
 */
function read(question: RateQuestion): { readonly core: readonly (readonly [string, string, boolean])[]; readonly other: readonly (readonly [string, string, boolean])[] } {
    const lists = { currencies: listRateCurrencies(graph, CORE_BLOCKS, SETTINGS.blockConversions), core: getCoreCurrencies(SETTINGS), blockConversions: SETTINGS.blockConversions };
    const rows: Equivalents = calculateEquivalents(graph, question, lists);
    const shown = (group: Equivalents['core']): (readonly [string, string, boolean])[] =>
        group.map(row => [row.currency, formatEquivalent(row.value, question.amount).text, row.estimate] as const);
    return { core: shown(rows.core), other: shown(rows.other) };
}

const SETTINGS: ValuationSettings = {
    config: DEFAULT_CONFIG,
    coreBlocks: CORE_BLOCKS,
    blockConversions: {
        'netherite block': { base: 'netherite ingot', multiplier: 9 },
        'diamond block': { base: 'diamond', multiplier: 9 },
        'emerald block': { base: 'emerald', multiplier: 9 },
    },
};

beforeAll(() => {
    graph = buildValuation(market(), SETTINGS).currencies;
});

describe('rate calculator', () => {
    test('offers every currency, and before it the block people pay with', () => {
        // Nobody pays with netherite blocks: the core currencies list the ingot
        expect(listRateCurrencies(graph, CORE_BLOCKS, SETTINGS.blockConversions)).toEqual(['Netherite ingot', 'Diamond block', 'Diamond', 'Emerald block', 'Emerald', 'Sunflower']);
    });

    test('Buying is what shops ask for the source, in each currency: 1 Netherite ingot costs 144 Diamond', () => {
        expect(read({ source: 'Netherite ingot', amount: 1, side: 'buy' })).toEqual({
            core: [
                ['Diamond block', '16', false],
                ['Diamond', '144', false],
                ['Emerald block', '288', true],
                ['Emerald', '2,592', true],
            ],
            other: [['Sunflower', '1,152', true]],
        });
    });

    test('Selling is what shops pay for the source: 1 Netherite ingot fetches 72 Diamond, and no shop pays sunflowers', () => {
        expect(read({ source: 'Netherite ingot', amount: 1, side: 'sell' })).toEqual({
            core: [
                ['Diamond block', '8', false],
                ['Diamond', '72', false],
                ['Emerald block', '72', true],
                ['Emerald', '648', true],
            ],
            other: [['Sunflower', '\u2014', false]],
        });
    });

    test('the same shops, seen from the diamond: values below 1 turn round as "1 per X"', () => {
        // Shops selling 72 diamonds for a netherite ingot ask 1 ingot per 72 diamonds;
        // shops selling an ingot for 144 diamonds pay 1 ingot per 144 diamonds
        expect(read({ source: 'Diamond', amount: 1, side: 'buy' }).core).toEqual([
            ['Netherite ingot', '1 per 72', false],
            ['Diamond block', '1 per 9', false],
            ['Emerald block', '2', false],
            ['Emerald', '18', false],
        ]);
        expect(read({ source: 'Diamond', amount: 1, side: 'sell' }).core[0]).toEqual(['Netherite ingot', '1 per 144', false]);
        expect(read({ source: 'Diamond', amount: 1, side: 'buy' }).other).toEqual([['Sunflower', '8', false]]);
    });

    test('scales with the amount; blocks are exactly 9 of their base', () => {
        expect(read({ source: 'Diamond block', amount: 2, side: 'buy' }).core).toEqual([
            ['Netherite ingot', '¼', false],
            ['Diamond', '18', false],
            ['Emerald block', '36', false],
            ['Emerald', '324', false],
        ]);
        expect(read({ source: 'Diamond', amount: 10, side: 'buy' }).core.slice(0, 2)).toEqual([
            ['Netherite ingot', '1 per 72', false],
            ['Diamond block', '1.11', false],
        ]);
    });

    test('rows without shops on the shown side come last in their group, whatever their value', () => {
        const quotes: Readonly<Record<string, Quote>> = {
            'Iron ingot': { buy: undefined, sell: 50, mid: 50, via: [], crossed: false },
            'Emerald': { buy: 150, sell: 144, mid: 147, via: ['Gold ingot'], crossed: false },
            // Worth less than an emerald by its mid rate, but shops ask more for it
            'Gold ingot': { buy: 160, sell: 100, mid: 126, via: [], crossed: false },
        };
        const stub: CurrencyGraph = { currencies: ['Diamond', 'Iron ingot', 'Emerald', 'Gold ingot'], quote: (_item, currency) => quotes[currency] };
        const lists = { currencies: stub.currencies, core: stub.currencies, blockConversions: SETTINGS.blockConversions };
        const ask = (side: RateQuestion['side']): Equivalents => calculateEquivalents(stub, { source: 'Diamond', amount: 1, side }, lists);
        expect(ask('buy').core.map(row => [row.currency, row.value, row.estimate, row.explanation])).toEqual([
            ['Emerald', 150, true, 'Estimate: no shop trades these two directly, so the rate goes through Gold ingot'],
            ['Gold ingot', 160, false, ''],
            ['Iron ingot', undefined, false, ''],
        ]);
        // Ordered by the value shown on each side
        expect(ask('sell').core.map(row => row.currency)).toEqual(['Iron ingot', 'Gold ingot', 'Emerald']);
    });

    test('starts from the source used last, else Diamond', () => {
        const currencies = ['Netherite ingot', 'Diamond', 'Emerald'];
        expect(pickSource(currencies, undefined)).toBe('Diamond');
        expect(pickSource(currencies, 'Emerald')).toBe('Emerald');
        expect(pickSource(currencies, 'Bb coin')).toBe('Diamond');
        expect(pickSource(['Emerald', 'Gold ingot'], undefined)).toBe('Emerald');
        expect(pickSource([], undefined)).toBe('');
    });

    test('puts the answer in words for screen readers', () => {
        const lists = { currencies: listRateCurrencies(graph, CORE_BLOCKS, SETTINGS.blockConversions), core: getCoreCurrencies(SETTINGS), blockConversions: SETTINGS.blockConversions };
        const diamond: RateQuestion = { source: 'Diamond', amount: 1, side: 'buy' };
        expect(describeAnswer(diamond, calculateEquivalents(graph, diamond, lists).core))
            .toBe('Buying: 1 Diamond is worth 1 Netherite ingot for every 72 Diamond, 1 Diamond block for every 9 Diamond');
        const netherite: RateQuestion = { source: 'Netherite ingot', amount: 1, side: 'sell' };
        const rows = calculateEquivalents(graph, netherite, lists);
        expect(describeAnswer(netherite, rows.core)).toBe('Selling: 1 Netherite ingot is worth 8 Diamond block, 72 Diamond');
        expect(rows.core.map(row => describeEquivalent(row, netherite))).toContain('about 648 Emerald');
        expect(describeEquivalent({ currency: 'Sunflower', value: undefined, estimate: false, explanation: '' }, netherite)).toBe('Sunflower: no shops');
    });

    test('explains estimates and crossed markets', () => {
        expect(describeRateSource({ via: [], crossed: false })).toBe('');
        expect(describeRateSource({ via: ['Diamond', 'Bb coin [loyalty 10]'], crossed: true }))
            .toBe('Estimate: no shop trades these two directly, so the rate goes through Diamond, Bb coin. Some shops pay more than others ask, so Buying and Selling show the middle rate');
    });
});

describe('formatEquivalent', () => {
    test.each([
        [20_880, 1, 'amount', '20,880'],
        [143.6, 1, 'amount', '144'],
        [85.5, 1, 'amount', '85.5'],
        [2.287, 1, 'amount', '2.29'],
        [1.98, 1, 'amount', '2'],
        [0.99, 1, 'amount', '1'],
        [0.5, 1, 'fraction', '½'],
        [0.667, 1, 'fraction', '⅔'],
        [0.75, 3, 'fraction', '¾'],
        [1 / 144, 1, 'ratio', '1 per 144'],
        [0.07, 10, 'ratio', '1 per 143'],
        [0.6, 1, 'ratio', '1 per 1.67'],
        [0.001, 0.0001, 'amount', '0.001'],
        [undefined, 1, 'none', '\u2014'],
        [Number.NaN, 1, 'none', '\u2014'],
        [0, 1, 'none', '\u2014'],
    ])('%s for %s reads %s %s', (value, amount, kind, text) => {
        expect(formatEquivalent(value, amount)).toEqual({ kind, text });
    });
});
