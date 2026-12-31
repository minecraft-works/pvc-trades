/**
 * Unit tests for src/valuation/price-graph.ts
 */
import { array, assert, double, integer, property } from 'fast-check';
import { describe, expect, test } from 'vitest';

import { TEST_SETTINGS } from '../test-fixtures.js';
import type { PairPrices } from './item-values.js';
import { buildMarketReferences } from './price-graph.js';
import type { PriceEntry } from './statistics.js';

let shopCount = 0;

/**
 * Offers of one market at shops of their own (other owners, far apart)
 * @param prices - Price per unit of each offer
 * @returns Price entries
 */
function shops(...prices: readonly number[]): PriceEntry[] {
    return prices.map(price => {
        shopCount++;
        return { price, x: shopCount * 100, y: 64, z: 0, owner: `Owner ${String(shopCount)}` };
    });
}

const OPTIONS = { anchor: 'emerald', settings: TEST_SETTINGS };

/**
 * Sand and cake put Diamond's goods level at 40 em; bread is 1 em in emerald shops
 * @param breadInDiamonds - The bread market in diamonds
 * @returns Pair prices
 */
const economy = (breadInDiamonds: PriceEntry[]): PairPrices => new Map([
    ['sand|emerald', shops(0.1, 0.1, 0.1)],
    ['sand|diamond', shops(0.0025, 0.0025, 0.0025)],
    ['cake|emerald', shops(4, 4, 4)],
    ['cake|diamond', shops(0.1, 0.1, 0.1)],
    ['bread|emerald', shops(1, 1, 1, 1, 1, 1, 1, 1, 1)],
    ['bread|diamond', breadInDiamonds],
]);

describe('buildMarketReferences', () => {
    test('a market with many shops keeps about its own median', () => {
        const reference = buildMarketReferences(economy(shops(0.1)), OPTIONS).get('bread|emerald');
        expect(reference?.shops).toBe(9);
        expect(reference?.price).toBeCloseTo(1, 1);
        expect(reference?.informed).toBe(true);
    });

    test('a one-shop market leans on the rest of the graph, but mostly keeps its shop', () => {
        // The graph expects bread at 1/40 diamond; the one shop asks 1/10
        const reference = buildMarketReferences(economy(shops(0.1)), OPTIONS).get('bread|diamond');
        expect(reference?.shops).toBe(1);
        expect(reference?.price).toBeLessThan(0.1);
        expect(reference?.price).toBeGreaterThan(0.05);
        expect(reference?.informed).toBe(true);
    });

    test('a market the graph knows nothing else about keeps its own reasonable price and is not informed', () => {
        const references = buildMarketReferences(new Map([
            ['diamond|emerald', shops(150, 150, 150)],
            ['beacon|diamond', shops(30)],
            ['wool|coin', shops(2, 4)],
            ['emerald|emerald', shops(1, 1)],
        ]), OPTIONS);
        expect(references.get('beacon|diamond')).toMatchObject({ shops: 1, informed: false });
        expect(references.get('beacon|diamond')?.price).toBeCloseTo(30);
        expect(references.get('wool|coin')).toEqual({ price: 2, shops: 2, informed: false });
        expect(references.get('emerald|emerald')).toMatchObject({ price: 1, informed: false });
    });

    test('consistent prices are recovered exactly, whatever the shrinkage', async () => {
        await assert(property(
            array(double({ min: 0.01, max: 100, noNaN: true }), { minLength: 3, maxLength: 3 }),
            double({ min: 0.05, max: 5, noNaN: true }),
            integer({ min: 1, max: 4 }),
            (values, shrinkage, count) => {
                const [diamond = 1, sand = 1, cake = 1] = values;
                const market = (price: number): PriceEntry[] => shops(...Array.from({ length: count }, () => price));
                const pairs: PairPrices = new Map([
                    ['diamond|emerald', market(diamond)],
                    ['sand|emerald', market(sand)],
                    ['sand|diamond', market(sand / diamond)],
                    ['cake|diamond', market(cake / diamond)],
                    ['cake|sand', market(cake / sand)],
                ]);
                for (const [key, reference] of buildMarketReferences(pairs, { ...OPTIONS, shrinkage })) {
                    const expected = pairs.get(key)?.[0]?.price ?? 0;
                    expect(reference.price / expected).toBeCloseTo(1, 4);
                }
            }
        ), { numRuns: 50 });
    });
});
