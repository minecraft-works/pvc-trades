/**
 * Unit tests for trade-cost.ts
 */

import { describe, expect, test } from 'vitest';

import { aggregateShoppingList } from './routing/navigation-helpers.js';
import { filterTrade } from './search/trade-filter.js';
import { createTrade, plainItem } from './test-fixtures.js';
import { formatTradeCost, formatTradeCostNames, getCostParts } from './trade-cost.js';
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
