/**
 * Unit tests for src/data-loader/shop-pipeline.ts
 */
import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { getRealStock } from '../search/shop-filter.js';
import { setupTestStores, TEST_SETTINGS } from '../test-fixtures.js';
import { getTradeKey } from '../trade-key.js';
import { buildValuation } from '../valuation/valuation.js';
import { restoreValuation } from '../valuation/valuation-model.js';
import { processShopPayload } from './shop-pipeline.js';

setupTestStores();

/**
 * A shop of its own selling one diamond
 * @param index - Shop number: owner and location
 * @param emeralds - Price in emeralds
 * @returns Shop in data.json shape
 */
const diamondShop = (index: number, emeralds: number): object => ({
    shopOwner: `Owner ${index}`,
    location: `${index * 100}.0, 64.0, 0.0`,
    world: 'world',
    recipes: [{
        resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 },
        item1: { type: 'EMERALD', name: 'Emerald', amount: emeralds },
        stock: 5,
    }],
});

const PAYLOAD = JSON.stringify({ data: [diamondShop(1, 8), diamondShop(2, 8), diamondShop(3, 8), diamondShop(4, 16)] });

describe('shop data pipeline', () => {
    test('processes every recipe into a trade with its key and deviation', () => {
        const result = processShopPayload(PAYLOAD, TEST_SETTINGS);
        if (result.kind !== 'processed') { throw new Error('expected processed data'); }
        const { trades, keys, deviations } = result.data;

        expect(trades.map(trade => [trade.x, trade.item1.amount])).toEqual([[100, 8], [200, 8], [300, 8], [400, 16]]);
        expect(keys).toEqual(trades.map(trade => getTradeKey(trade)));
        expect(deviations.map(deviation => deviation?.percent)).toEqual([0, 0, 0, 100]);
    });

    test('returns data that survives posting to another thread', () => {
        const result = structuredClone(processShopPayload(PAYLOAD, TEST_SETTINGS));
        if (result.kind !== 'processed') { throw new Error('expected processed data'); }

        const restored = restoreValuation(result.data.prices, TEST_SETTINGS);
        const built = buildValuation(result.data.trades, TEST_SETTINGS);
        expect(restored.getValue('Diamond')).toBe(built.getValue('Diamond'));
        expect(restored.currencies.currencies).toEqual(built.currencies.currencies);
    });

    test('rejects JSON that is not shop data, and throws on text that is not JSON', () => {
        expect(processShopPayload(JSON.stringify({ data: [{ recipes: 'none' }] }), TEST_SETTINGS)).toEqual({ kind: 'invalid' });
        expect(() => processShopPayload('<html>', TEST_SETTINGS)).toThrow(SyntaxError);
    });

    test('merges identical trades of one shop into one, never across shops (ADR-045)', () => {
        const recipe = { resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 8 }, stock: 5 };
        const twice = (index: number, owner: string): object => ({
            shopOwner: owner, location: `${index * 100}.0, 64.0, 0.0`, world: 'world', recipes: [recipe, { ...recipe, stock: 9 }],
        });
        const result = processShopPayload(JSON.stringify({ data: [twice(1, 'Owner 1'), twice(2, 'Owner 1'), twice(3, ADMIN_SHOP_OWNER)] }), TEST_SETTINGS);
        if (result.kind !== 'processed') { throw new Error('expected processed data'); }
        const { trades, keys } = result.data;

        expect(trades.map(trade => [trade.x, trade.stock])).toEqual([[100, 9], [200, 9], [300, 9]]);
        expect(new Set(keys).size).toBe(3);
        // The admin shop's stock stays a placeholder for unlimited
        expect(trades.map(trade => getRealStock(trade))).toEqual([9, 9, undefined]);
    });

    test('marks the trades of a full chest and leaves them out of the prices (ADR-038)', () => {
        // 54 stacks of diamonds at 1 emerald: a bargain nobody can buy
        const full = { ...diamondShop(5, 1), recipes: [{ resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 64 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 64 }, stock: 54 }] };
        const result = processShopPayload(JSON.stringify({ data: [diamondShop(1, 8), diamondShop(2, 8), diamondShop(3, 16), diamondShop(4, 16), full] }), TEST_SETTINGS);
        if (result.kind !== 'processed') { throw new Error('expected processed data'); }
        const { trades, deviations } = result.data;

        expect(trades.map(trade => trade.chestFull === true)).toEqual([false, false, false, false, true]);
        // The reasonable price stays 8 emeralds (lower with the full shop), and the full shop is still judged against it
        expect(deviations.map(deviation => deviation?.percent)).toEqual([0, 0, 100, 100, -87]);
    });

    test('caps the stock of a nearly full chest at the payments it still takes (ADR-038)', () => {
        // 25 slots of diamonds and 28 of emerald blocks: the free slot and the last stack's 12 spare take 76 blocks, six payments of 11
        const diamond = { type: 'DIAMOND', name: '', amount: 1 };
        const blocks = { type: 'EMERALD_BLOCK', name: '', amount: 10 };
        const exchange = { shopOwner: 'Larryy', location: '83.0, 69.0, -3477.0', world: 'world', recipes: [
            { resultItem: diamond, item1: { ...blocks, amount: 11 }, stock: 1591 },
            { resultItem: blocks, item1: diamond, stock: 178 },
        ] };
        const result = processShopPayload(JSON.stringify({ data: [exchange] }), TEST_SETTINGS);
        if (result.kind !== 'processed') { throw new Error('expected processed data'); }
        const [sold, bought] = result.data.trades;

        expect([sold?.stock, sold?.roomLimit, sold?.chestFull]).toEqual([6, 6, undefined]);
        expect([bought?.stock, bought?.roomLimit]).toEqual([178, undefined]);
    });
});
