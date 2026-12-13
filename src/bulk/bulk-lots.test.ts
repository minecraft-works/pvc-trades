import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { type BulkLot, compareLotTies, getNeedKey, measureNeed, nearlyEqual, preferMoney, sumLines } from './bulk-lots.js';

const CONVERSIONS: Readonly<BlockConversions> = { 'diamond block': { base: 'diamond', multiplier: 9 } };

/**
 * Whether a trade is paid in emeralds, the money of these tests
 * @param trade - Trade
 * @returns True for a cost in emeralds
 */
function paysMoney(trade: Readonly<Trade>): boolean {
    return trade.item1.type === 'EMERALD';
}

function makeLot(trade: Trade, overrides: Partial<BulkLot> = {}): BulkLot {
    return { trade, key: 'a', units: 1, value: 1, estimated: false, pile: 'p', draw: 1, limit: 10, pileSize: 10, ...overrides };
}

describe('getNeedKey', () => {
    test('a plain item by any of its names or forms, or an exact stack', () => {
        expect(getNeedKey({ item: 'Diamond block' }, CONVERSIONS)).toBe(getNeedKey({ item: 'minecraft:diamond' }, CONVERSIONS));
        expect(getNeedKey({ item: 'Dirt “Diamond”', stack: 'stack:dirt' }, CONVERSIONS)).toBe('stack:dirt');
    });
});

describe('measureNeed', () => {
    test('counts a plain item in base units, whole units only', () => {
        expect(measureNeed({ item: 'diamond block', amount: 2.5 }, CONVERSIONS)).toEqual({ name: 'Diamond', unitSize: 9, units: 27 });
    });

    test('counts an exact stack in stacks of itself', () => {
        expect(measureNeed({ item: 'Diamond block', amount: 2, stack: 'stack:x' }, CONVERSIONS)).toEqual({ name: 'Diamond block', unitSize: 1, units: 2 });
    });

    test('takes an amount that is not a number, or below zero, as none', () => {
        expect(measureNeed({ item: 'Diamond', amount: Number.NaN }, CONVERSIONS).units).toBe(0);
        expect(measureNeed({ item: 'Diamond', amount: -3 }, CONVERSIONS).units).toBe(0);
    });
});

describe('nearlyEqual', () => {
    test('ignores rounding, not real differences', () => {
        expect(nearlyEqual(0.1 + 0.2, 0.3)).toBe(true);
        expect(nearlyEqual(0, 0)).toBe(true);
        expect(nearlyEqual(1, 1.0001)).toBe(false);
    });
});

describe('compareLotTies', () => {
    const trade = createTrade(1, 1, 'Diamond', 1);

    test('firm rates first, then smaller lots, more stock and the trade key', () => {
        const sorted = [
            makeLot(trade, { key: 'estimate', estimated: true }),
            makeLot(trade, { key: 'big', units: 64 }),
            makeLot(trade, { key: 'little stock', limit: 1 }),
            makeLot(trade, { key: 'b' }),
            makeLot(trade, { key: 'a' }),
        ].toSorted(compareLotTies);
        expect(sorted.map(lot => lot.key)).toEqual(['a', 'b', 'little stock', 'big', 'estimate']);
    });
});

describe('preferMoney', () => {
    const forEmeralds = createTrade(1, 1, 'Diamond', 1);
    const forDirt = { ...createTrade(1, 1, 'Diamond', 1), item1: { type: 'DIRT', name: '', amount: 1 } };

    test('leaves out the lots and unpriced trades paid in goods', () => {
        const choice = preferMoney([makeLot(forEmeralds), makeLot(forDirt)], [forDirt, forEmeralds], paysMoney);
        expect(choice).toMatchObject({ goodsOnly: false, paidInGoods: 2, unpriced: 1 });
        expect(choice.lots.map(lot => lot.trade)).toEqual([forEmeralds]);
    });

    test('uses the lots paid in goods when no lot is paid in money', () => {
        const choice = preferMoney([makeLot(forDirt)], [forDirt], paysMoney);
        expect(choice).toMatchObject({ goodsOnly: true, paidInGoods: 0, unpriced: 1 });
        expect(choice.lots).toHaveLength(1);
    });

    test('counts every trade as money without a test', () => {
        expect(preferMoney([makeLot(forDirt)], [forDirt], undefined)).toMatchObject({ goodsOnly: false, paidInGoods: 0, unpriced: 1 });
    });
});

describe('sumLines', () => {
    test('adds up each currency and the reference total, an estimate when any line is', () => {
        const lines = [
            { purchases: 2, valuePerPurchase: 9, estimated: false, cost: [{ name: 'Emerald', amount: 9 }] },
            { purchases: 1, valuePerPurchase: 20, estimated: true, cost: [{ name: 'Emerald', amount: 2 }, { name: 'Diamond', amount: 2 }] },
        ];
        expect(sumLines(lines, line => line.cost)).toEqual({
            referenceTotal: 38,
            estimated: true,
            totals: [{ name: 'Emerald', amount: 20 }, { name: 'Diamond', amount: 2 }],
        });
        expect(sumLines([], () => [])).toEqual({ referenceTotal: 0, estimated: false, totals: [] });
    });
});
