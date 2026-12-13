import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { setupTestStores, TEST_SETTINGS } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import type { PairPrices } from './item-values.js';
import { buildValuation } from './valuation.js';
import { assembleValuation, buildRates, restoreValuation, toPriceTables } from './valuation-model.js';

setupTestStores();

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
        { resultItem: { type: gives[1], name: '', amount: gives[0] }, item1: { type: takes[1], name: '', amount: takes[0] }, stock: 5 },
        { shopOwner: `Owner ${shopCount}`, location: `${shopCount * 100}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        [],
    );
}

const atShops = (count: number, make: () => Trade): Trade[] => Array.from({ length: count }, make);

// Diamonds at 10 and 9 emeralds, netherite at 2 diamond blocks, sand and glass for diamonds
const trades = (): Trade[] => [
    ...atShops(3, () => offer([1, 'DIAMOND'], [10, 'EMERALD'])),
    ...atShops(3, () => offer([9, 'EMERALD'], [1, 'DIAMOND'])),
    ...atShops(3, () => offer([1, 'NETHERITE_INGOT'], [2, 'DIAMOND_BLOCK'])),
    ...atShops(3, () => offer([18, 'DIAMOND'], [1, 'NETHERITE_INGOT'])),
    ...atShops(4, () => offer([64, 'SAND'], [1, 'DIAMOND'])),
    offer([16, 'GLASS'], [1, 'DIAMOND']),
];

describe('restoreValuation', () => {
    test('gives the page the same prices as the shop data worker, from the tables it posted', () => {
        const built = buildValuation(trades(), TEST_SETTINGS);
        // Posting between threads copies the tables the way structuredClone does, and refuses functions
        const restored = restoreValuation(structuredClone(toPriceTables(built)), TEST_SETTINGS);

        for (const item of ['Diamond', 'Diamond block', 'Netherite ingot', 'Sand', 'Glass', 'Emerald', 'Dirt']) {
            expect(restored.getValue(item), item).toBe(built.getValue(item));
        }
        expect(restored.currencies.currencies).toEqual(built.currencies.currencies);
        expect(restored.currencies.quote('Netherite ingot', 'Emerald')).toEqual(built.currencies.quote('Netherite ingot', 'Emerald'));
        expect(restored.yardsticks).toEqual(built.yardsticks);
    });
});

describe('buildRates', () => {
    test('anchors every currency that trades into emeralds at its mid rate, by lowercase name', () => {
        const { anchors, currencies } = buildRates(buildValuation(trades(), TEST_SETTINGS).pairPrices, TEST_SETTINGS);
        expect(currencies.currencies).toEqual(expect.arrayContaining(['Diamond', 'Netherite ingot']));
        expect(anchors.get('diamond')).toBeCloseTo(Math.sqrt(90));
        expect(anchors.get('netherite ingot')).toBeCloseTo(Math.sqrt(90) * 18);
    });

    test('anchors nothing without pair prices', () => {
        const { anchors, currencies } = buildRates(new Map() as PairPrices, TEST_SETTINGS);
        expect(currencies.currencies).toEqual([]);
        expect(anchors.size).toBe(0);
    });
});

describe('assembleValuation', () => {
    test('values a currency and its blocks by the rates, and other goods by their trusted trade values', () => {
        const tables = toPriceTables(buildValuation(trades(), TEST_SETTINGS));
        const valuation = assembleValuation(tables, buildRates(tables.pairPrices, TEST_SETTINGS), TEST_SETTINGS);

        expect(valuation.getValue('Diamond')).toBeCloseTo(Math.sqrt(90));
        expect(valuation.getValue('Diamond block')).toBeCloseTo(9 * Math.sqrt(90));
        expect(valuation.getValue('Sand')).toBeCloseTo(Math.sqrt(90) / 64);
        // One shop is too few to trust a price
        expect(valuation.getValue('Glass')).toBeUndefined();
    });
});
