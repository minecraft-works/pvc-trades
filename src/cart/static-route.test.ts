import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import { getTradeKey } from '../trade-key.js';
import type { CartItem } from './cart-item.js';
import { orderStatic } from './static-route.js';

/**
 * A cart item at a shop on the x axis
 * @param east - The shop's x
 * @param step - Its place in a chain's order
 * @returns Item
 */
function at(east: number, step?: number): CartItem {
    const trade = { ...createTrade(1, 2, `Item ${String(east)}`, 3), x: east, z: 0, world: 'world' };
    return step === undefined ? { trade, quantity: 1 } : { trade, step, quantity: 1 };
}

const names = (items: readonly CartItem[]): number[] => items.map(item => item.trade.x);
const keys = (items: readonly CartItem[]): string[] => items.map(item => getTradeKey(item.trade));

describe('orderStatic', () => {
    test('keeps the saved order, however long it is, and skips what left the cart', () => {
        const [a, b, c] = [at(300), at(100), at(200)];

        expect(names(orderStatic([a, b, c], keys([a, b, c])))).toEqual([300, 100, 200]);
        expect(names(orderStatic([a, c], keys([a, b, c])))).toEqual([300, 200]);
    });

    test('puts a new stop where it adds the least walking', () => {
        const [near, far] = [at(100), at(1000)];

        expect(names(orderStatic([near, far, at(500)], keys([near, far])))).toEqual([100, 500, 1000]);
        expect(names(orderStatic([near, far, at(2000)], keys([near, far])))).toEqual([100, 1000, 2000]);
    });

    test('a chain\'s new steps follow the steps already there, in their order; other stops never go before them', () => {
        const [first, rest] = [at(900, 0), at(100)];

        const route = orderStatic([first, rest, at(500, 2), at(800, 1), at(50)], keys([first, rest]));

        expect(names(route)).toEqual([900, 800, 500, 100, 50]);
    });
});
