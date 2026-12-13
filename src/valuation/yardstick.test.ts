/**
 * Unit tests for src/valuation/yardstick.ts
 */
import { describe, expect, test } from 'vitest';

import { TEST_SETTINGS } from '../test-fixtures.js';
import type { CurrencyGraph, Quote } from './currency-graph.js';
import type { MarketReference } from './price-graph.js';
import { buildYardsticks, getTightRates } from './yardstick.js';

const quote = (buy: number | undefined, sell: number | undefined, mid: number): Quote => ({ buy, sell, mid, via: [], crossed: false });
const reference = (price: number, shops: number, informed = true): MarketReference => ({ price, shops, informed });

describe('getTightRates', () => {
    test('keeps the currencies whose buy and sell rates are close, and Emerald', () => {
        const quotes: Readonly<Record<string, Quote>> = {
            Emerald: quote(1, 1, 1),
            Diamond: quote(171, 144, 157),
            'Gold ingot': quote(3.17, 0.7, 1.49),
            'Iron ingot': quote(undefined, 1, 1),
        };
        const graph: CurrencyGraph = { currencies: Object.keys(quotes), quote: item => quotes[item] };
        expect(getTightRates(graph)).toEqual(new Map([['emerald', 1], ['diamond', 157]]));
    });
});

describe('buildYardsticks', () => {
    const rates = new Map([['emerald', 1], ['diamond', 157]]);

    test('picks each good\'s cheapest market across tight currencies, in emeralds', () => {
        const yardsticks = buildYardsticks(new Map([
            ['golden carrot|emerald', reference(0.49, 8)],
            ['golden carrot|diamond', reference(1 / 16, 6)],
            ['golden carrot|gold ingot', reference(0.01, 5)],
            ['paper|emerald', reference(2.5, 2)],
            ['paper|diamond', reference(1 / 192, 3)],
        ]), rates, ['Emerald', 'Diamond', 'Gold ingot'], TEST_SETTINGS);
        expect(yardsticks.get('golden carrot')).toEqual({ currency: 'emerald', value: 0.49, trusted: true });
        expect(yardsticks.get('paper')).toMatchObject({ currency: 'diamond', trusted: true });
        expect(yardsticks.get('paper')?.value).toBeCloseTo(157 / 192);
    });

    test('a thin market counts only when the graph knows more about the item, and is not trusted', () => {
        const yardsticks = buildYardsticks(new Map([
            ['bread|emerald', reference(0.5, 1, true)],
            ['bread|diamond', reference(0.1, 3)],
            ['beacon|emerald', reference(10, 1, false)],
        ]), rates, ['Emerald', 'Diamond'], TEST_SETTINGS);
        expect(yardsticks.get('bread')).toEqual({ currency: 'emerald', value: 0.5, trusted: false });
        expect(yardsticks.has('beacon')).toBe(false);
    });

    test('currencies get no yardstick: exchange offers are judged among themselves', () => {
        const yardsticks = buildYardsticks(new Map([['diamond|emerald', reference(150, 5)]]), rates, ['Emerald', 'Diamond'], TEST_SETTINGS);
        expect(yardsticks.has('diamond')).toBe(false);
    });
});
