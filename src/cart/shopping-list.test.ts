/**
 * Unit tests for src/cart/shopping-list.ts
 */
import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { aggregateShoppingList } from './shopping-list.js';

describe('aggregateShoppingList', () => {
    test('returns empty maps for empty cart', () => {
        const result = aggregateShoppingList([]);
        expect(result.costs.size).toBe(0);
        expect(result.gains.size).toBe(0);
    });

    test('aggregates single item correctly', () => {
        const trade = createTrade(1, 10, 'Diamond Sword', 1);
        const result = aggregateShoppingList([{ trade, quantity: 2 }]);
        
        expect(result.costs.get('Emerald')).toBe(20); // 10 * 2
        expect(result.gains.get('Diamond Sword')).toBe(2); // 1 * 2
    });

    test('aggregates multiple items with same cost', () => {
        const trade1 = createTrade(1, 5, 'Item A', 1);
        const trade2 = createTrade(1, 3, 'Item B', 1);
        const result = aggregateShoppingList([
            { trade: trade1, quantity: 1 },
            { trade: trade2, quantity: 1 }
        ]);
        
        expect(result.costs.get('Emerald')).toBe(8); // 5 + 3
        expect(result.gains.get('Item A')).toBe(1);
        expect(result.gains.get('Item B')).toBe(1);
    });

    test('handles items with item2 cost', () => {
        const trade: Trade = {
            ...createTrade(1, 5, 'Special Item', 1),
            item2: { type: 'DIAMOND', name: '', amount: 2 }
        };
        const result = aggregateShoppingList([{ trade, quantity: 3 }]);
        
        expect(result.costs.get('Emerald')).toBe(15); // 5 * 3
        expect(result.costs.get('Diamond')).toBe(6); // 2 * 3
    });

    test('aggregates gains for same result item', () => {
        const trade1 = createTrade(64, 1, 'Cobblestone', 10);
        const trade2 = createTrade(32, 1, 'Cobblestone', 5);
        const result = aggregateShoppingList([
            { trade: trade1, quantity: 2 },
            { trade: trade2, quantity: 1 }
        ]);
        
        expect(result.gains.get('Cobblestone')).toBe(160); // 64*2 + 32*1
    });
});
