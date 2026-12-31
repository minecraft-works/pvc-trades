import { describe, expect, test } from 'vitest';

import { setupTestStores, TEST_SETTINGS } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { summarizeMarket } from './market-summary.js';

setupTestStores();

interface OfferOptions {
    readonly x?: number;
    readonly owner?: string;
    readonly stock?: number;
    readonly second?: string;
}

/**
 * A trade at (x, 64, 0)
 * @param result - Item type bought
 * @param amount - Items per trade
 * @param cost - Item type paid
 * @param price - Items paid per trade
 * @param options - Shop position and owner, stock, second cost item
 * @returns The trade
 */
function offer(result: string, amount: number, cost: string, price: number, options: OfferOptions = {}): Trade {
    const { x = 0, owner = `owner-${String(x)}`, stock = 5, second } = options;
    return {
        stock,
        x,
        world: 'overworld',
        resultName: result,
        resultAmount: amount,
        y: 64, z: 0,
        item1: { type: cost, name: '', amount: price },
        item2: second ? { type: second, name: '', amount: 1 } : undefined,
        resultItem: { type: result, name: '', amount },
        displayStock: stock * amount,
        resultText: result.toLowerCase(),
        costText: cost.toLowerCase(),
        loreText: '',
        shulkerItems: undefined,
        costName: cost,
        shopOwner: owner,
    };
}

const OPTIONS = { minShops: 2, maxNameLength: 128 };

describe('summarizeMarket', () => {
    test('records the stock-weighted reasonable price, minimum, offers and independent shops per pair in base units', () => {
        const rows = summarizeMarket([
            offer('ELYTRA', 1, 'DIAMOND', 12, { x: 0 }),
            offer('ELYTRA', 1, 'DIAMOND', 16, { x: 100 }),
            // 2 diamond blocks = 18 diamonds
            offer('ELYTRA', 1, 'DIAMOND_BLOCK', 2, { x: 200 }),
        ], TEST_SETTINGS, OPTIONS);

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ item: 'elytra', currency: 'diamond', min: 12, offers: 3, shops: 3 });
        // Stock-weighted lower quantile (q = 0.20) across equal-weight shops at 12, 16, 18
        expect(rows[0]?.median).toBeCloseTo(12.4, 5);
    });

    test('favours deeply stocked competitive offers over overpriced low-stock listings', () => {
        const rows = summarizeMarket([
            offer('ELYTRA', 1, 'DIAMOND', 16, { x: 0, stock: 40 }),
            offer('ELYTRA', 1, 'DIAMOND', 18, { x: 100, stock: 20 }),
            offer('ELYTRA', 1, 'DIAMOND', 32, { x: 200, stock: 2 }),
            offer('ELYTRA', 1, 'DIAMOND', 64, { x: 300, stock: 1 }),
        ], TEST_SETTINGS, OPTIONS);

        expect(rows[0]?.median).toBeGreaterThanOrEqual(16);
        expect(rows[0]?.median).toBeLessThan(18);
    });

    test('leaves out sold-out offers, two-item costs and pairs without enough independent shops', () => {
        const rows = summarizeMarket([
            offer('ELYTRA', 1, 'DIAMOND', 12, { x: 0 }),
            offer('ELYTRA', 1, 'DIAMOND', 14, { x: 100 }),
            offer('ELYTRA', 1, 'DIAMOND', 1, { x: 300, stock: 0 }),
            offer('ELYTRA', 1, 'DIAMOND', 2, { x: 400, second: 'EMERALD' }),
            // One owner's two shops count as one source
            offer('SAND', 64, 'EMERALD', 1, { x: 0, owner: 'Bob' }),
            offer('SAND', 32, 'EMERALD', 1, { x: 500, owner: 'bob' }),
        ], TEST_SETTINGS, OPTIONS);

        expect(rows).toEqual([{ item: 'elytra', currency: 'diamond', median: 12, min: 12, offers: 2, shops: 2 }]);
    });

    test('sorts rows and skips names longer than the limit', () => {
        const trades = ['SAND', 'APPLE', 'VERY_LONG_ITEM_NAME'].flatMap(item => [
            offer(item, 1, 'EMERALD', 1, { x: 0 }),
            offer(item, 1, 'EMERALD', 1, { x: 100 }),
        ]);

        const rows = summarizeMarket(trades, TEST_SETTINGS, { minShops: 2, maxNameLength: 10 });

        expect(rows.map(row => row.item)).toEqual(['apple', 'sand']);
    });
});
