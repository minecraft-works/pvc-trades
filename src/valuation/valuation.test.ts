import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { setupTestStores, TEST_SETTINGS } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { buildValuation } from './valuation.js';

setupTestStores();

let shopCount = 0;

/**
 * A trade at a shop of its own: a new owner, 100 blocks from the previous shop
 * @param gives - Amount and item type the shop gives
 * @param takes - Amount and item type the shop takes
 * @param stock - Uses left
 * @returns Processed trade
 */
function offer(gives: readonly [number, string], takes: readonly [number, string], stock = 5): Trade {
    shopCount++;
    return processTrade(
        { resultItem: { type: gives[1], name: '', amount: gives[0] }, item1: { type: takes[1], name: '', amount: takes[0] }, stock },
        { shopOwner: `Owner ${shopCount}`, location: `${shopCount * 100}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        [],
    );
}

const atShops = (count: number, make: () => Trade): Trade[] => Array.from({ length: count }, make);

// Diamonds sell for 16 emeralds and are bought for 9 (a mid rate of 12); sand sells for 1 diamond a stack
const market = (): Trade[] => [
    ...atShops(3, () => offer([1, 'DIAMOND'], [16, 'EMERALD'])),
    ...atShops(3, () => offer([9, 'EMERALD'], [1, 'DIAMOND'])),
    ...atShops(4, () => offer([64, 'SAND'], [1, 'DIAMOND'])),
];

describe('buildValuation', () => {
    test('values a currency at its exchange rate, its block at nine times that, and emeralds at one', () => {
        const valuation = buildValuation(market(), TEST_SETTINGS);
        expect(valuation.currencies.quote('Diamond', 'Emerald')).toMatchObject({ buy: 16, sell: 9, mid: 12 });
        expect(valuation.getValue('Diamond')).toBe(12);
        expect(valuation.getValue('Diamond block')).toBe(108);
        expect(valuation.getValue('Emerald')).toBe(1);
    });

    test('values goods in emeralds through the currency they are sold for', () => {
        const valuation = buildValuation(market(), TEST_SETTINGS);
        expect(valuation.pairPrices.get('sand|diamond')?.map(entry => entry.price)).toEqual([1 / 64, 1 / 64, 1 / 64, 1 / 64]);
        expect(valuation.getValue('Sand')).toBeCloseTo(12 / 64);
        expect(valuation.getValue('Cobblestone')).toBeUndefined();
    });

    test('leaves out offers that cannot be used: sold out, or at a shop whose chest is full', () => {
        const unusable = [
            ...atShops(3, () => offer([1, 'DIAMOND'], [2, 'EMERALD'], 0)),
            ...atShops(3, () => ({ ...offer([1, 'DIAMOND'], [3, 'EMERALD']), chestFull: true })),
        ];
        const valuation = buildValuation([...market(), ...unusable], TEST_SETTINGS);
        expect(valuation.getValue('Diamond')).toBe(12);
        expect(valuation.pairPrices.get('diamond|emerald')?.map(entry => entry.price)).toEqual([16, 16, 16]);
    });

    test('compares prices across currencies only at a tight exchange rate (ADR-037)', () => {
        expect(buildValuation(market(), TEST_SETTINGS).tightRates.has('diamond')).toBe(false);

        const tight = buildValuation([
            ...atShops(3, () => offer([1, 'DIAMOND'], [10, 'EMERALD'])),
            ...atShops(3, () => offer([9, 'EMERALD'], [1, 'DIAMOND'])),
            ...atShops(4, () => offer([64, 'SAND'], [1, 'DIAMOND'])),
        ], TEST_SETTINGS);
        expect(tight.tightRates.get('diamond')).toBeCloseTo(Math.sqrt(90));
        expect(tight.marketReferences.has('sand|diamond')).toBe(true);
        expect(tight.yardsticks.get('sand')).toMatchObject({ currency: 'diamond', trusted: true });
        expect(tight.yardsticks.get('sand')?.value).toBeCloseTo(Math.sqrt(90) / 64);
    });

    test('knows no prices without trades', () => {
        const valuation = buildValuation([], TEST_SETTINGS);
        expect(valuation.pairPrices.size).toBe(0);
        expect(valuation.getValue('Diamond')).toBeUndefined();
        expect(valuation.getValue('Emerald')).toBe(1);
    });
});
