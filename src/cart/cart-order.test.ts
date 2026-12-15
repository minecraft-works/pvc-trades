import { describe, expect, test } from 'vitest';

import type { CartItem } from './cart-item.js';
import { orderCartItems } from './cart-order.js';

function makeItem(x: number): CartItem {
    return {
        quantity: 1,
        trade: {
            x, y: 64, z: 0, world: 'world', stock: 10, displayStock: 10,
            item1: { type: 'EMERALD', name: '', amount: 1 },
            resultItem: { type: 'DIRT', name: '', amount: 1 },
            resultText: '1x Dirt', costText: '1x Emerald', loreText: '', shulkerItems: undefined,
            resultName: 'Dirt', resultAmount: 1, costName: 'Emerald',
        },
    };
}

// On a line: 0, 100, 250, 300
const [p0, p100, p250, p300] = [0, 100, 250, 300].map(x => makeItem(x)) as [CartItem, CartItem, CartItem, CartItem];
const xs = (ordered: readonly CartItem[]): number[] => ordered.map(item => item.trade.x);

describe('orderCartItems', () => {
    test('visits the items with a place first, in that order, then the rest from the last of them', () => {
        expect(xs(orderCartItems([p0, { ...p300, step: 4 }, p100, { ...p250, step: 1 }]))).toEqual([250, 300, 100, 0]);
        expect(xs(orderCartItems([p0, p100, { ...p300, step: 0 }, p250]))).toEqual([300, 250, 100, 0]);
    });

    test('sorts everything from the origin when no item has a place', () => {
        expect(xs(orderCartItems([p100, p300, p0, p250], { x: 0, z: 0, world: 'world' }))).toEqual([0, 100, 250, 300]);
    });
});
