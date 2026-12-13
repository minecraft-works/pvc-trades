import { describe, expect, test } from 'vitest';

import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { CartItem } from './cart-item.js';
import { appendToRouteOrder, getRouteOrder, withRouteOrder } from './route-order.js';

function makeTrade(x: number): Trade {
    return {
        x, y: 64, z: 0, world: 'world', stock: 10, displayStock: 10,
        item1: { type: 'EMERALD', name: '', amount: 1 },
        resultItem: { type: 'DIRT', name: '', amount: 1 },
        resultText: '1x Dirt', costText: '1x Emerald', loreText: '', shulkerItems: undefined,
        resultName: 'Dirt', resultAmount: 1, costName: 'Emerald',
    };
}

const [a, b, c] = [1, 2, 3].map(x => makeTrade(x)) as [Trade, Trade, Trade];
const items: readonly CartItem[] = [a, b, c].map(trade => ({ trade, quantity: 2 }));
const keys = (...trades: Trade[]): string[] => trades.map(trade => getTradeKey(trade));

describe('route order', () => {
    test('sets the order of the given trades in the cart and leaves the rest unordered', () => {
        const ordered = withRouteOrder(items, keys(c, makeTrade(9), a));

        expect(getRouteOrder(ordered)).toEqual(keys(c, a));
        expect(ordered.map(item => item.quantity)).toEqual([2, 2, 2]);
        expect(getRouteOrder(withRouteOrder(ordered, []))).toEqual([]);
    });

    test('appends trades after the order already set, moving one already in it', () => {
        const ordered = appendToRouteOrder(withRouteOrder(items, keys(a, b)), keys(c, a));

        expect(getRouteOrder(ordered)).toEqual(keys(b, c, a));
    });
});
