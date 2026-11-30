/**
 * Unit tests for trade-cost.ts
 */

import { describe, expect, test } from 'vitest';

import { aggregateShoppingList } from './routing/navigation-helpers.js';
import { formatUnitPrice } from './search/query.js';
import { filterTrade } from './search/trade-filter.js';
import { createTrade, plainItem } from './test-fixtures.js';
import { formatTradeCost, formatTradeCostNames, getCostDisplayInfo, getCostParts, getUnitPriceText } from './trade-cost.js';
import type { Trade } from './types.js';

const EMERALD = 'EMERALD';
const DIAMOND_TITLE = 'Diamond';

describe('formatTradeCost', () => {
    test('single-item cost includes amount', () => {
        expect(formatTradeCost({ item1: plainItem(EMERALD, 64) })).toBe('64× Emerald');
    });

    test('two-item cost lists each item once with its own amount', () => {
        expect(formatTradeCost({ item1: plainItem('DIAMOND_BLOCK', 5), item2: plainItem('EMERALD_BLOCK', 3) }))
            .toBe('5× Diamond block + 3× Emerald block');
        expect(formatTradeCostNames({ item1: plainItem('DIAMOND_BLOCK', 5), item2: plainItem('EMERALD_BLOCK', 3) }))
            .toBe('Diamond block + Emerald block');
    });
});

describe('shulker box costs', () => {
    const cobbleShulker: Trade = {
        ...createTrade(3, 1, DIAMOND_TITLE, 41),
        item1: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x COBBLESTONE', '- 64x COBBLESTONE'] },
        costName: 'Shulker box',
        costText: 'shulker box cobblestone',
    };

    test('are shown as their contents', () => {
        expect(getCostParts(cobbleShulker)).toEqual([{ amount: 128, name: 'Cobblestone' }]);
        expect(formatTradeCost(cobbleShulker)).toBe('128× Cobblestone');
        const mixed = { ...cobbleShulker, item1: { ...cobbleShulker.item1, lore: ['- 64x COBBLESTONE', '- 10x SAND'] } };
        expect(formatTradeCostNames(mixed)).toBe('Shulker box (Cobblestone, Sand)');
    });

    test('can be found by their contents, also with an exact query', () => {
        expect(filterTrade(cobbleShulker, '', 'cobble')).toBeDefined();
        expect(filterTrade(cobbleShulker, '', '"cobblestone"')).toBeDefined();
        expect(filterTrade(cobbleShulker, '', '"stone"')).toBeUndefined();
    });

    test('add their contents to the shopping list totals', () => {
        const list = aggregateShoppingList([{ trade: cobbleShulker, quantity: 2 }]);
        expect(list.costs.get('Cobblestone')).toBe(256);
        expect(list.costs.has('Shulker box')).toBe(false);
    });
});

describe('getCostDisplayInfo', () => {
    test('keeps the first amount in its column and pairs later amounts with their names', () => {
        expect(getCostDisplayInfo({
            item1: plainItem('GOLD_INGOT', 2),
            item2: plainItem('IRON_INGOT', 6),
        })).toEqual({
            costAmt: '2',
            costName: 'Gold ingot + 6 Iron ingot',
            costTitle: '2× Gold ingot + 6× Iron ingot',
        });
    });

    test('keeps the existing display for a single-item cost', () => {
        expect(getCostDisplayInfo({
            item1: plainItem('EMERALD', 3),
        })).toEqual({
            costAmt: '3',
            costName: 'Emerald',
            costTitle: '3× Emerald',
        });
    });
});

describe('getUnitPriceText', () => {
    test('gives the price per item when several items are received for one cost item', () => {
        expect(getUnitPriceText({ item1: plainItem('EMERALD', 4) }, 2)).toBe(formatUnitPrice(4, 2));
    });

    test('gives no price for a single item, a two-item cost or a mixed shulker', () => {
        expect(getUnitPriceText({ item1: plainItem('EMERALD', 4) }, 1)).toBe('');
        expect(getUnitPriceText({ item1: plainItem('EMERALD', 4), item2: plainItem('DIAMOND', 1) }, 2)).toBe('');
        const mixed = { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x COBBLESTONE', '- 10x SAND'] };
        expect(getUnitPriceText({ item1: mixed }, 2)).toBe('');
    });
});
