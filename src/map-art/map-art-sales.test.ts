import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { describeSales, indexListedSales, salesSearch } from './map-art-sales.js';

function at(trade: Trade, shopOwner: string, shopName: string): Trade {
    return { ...trade, shopOwner, shopName };
}

describe('salesSearch', () => {
    test('takes the name most of its shops sell it under, in no one shop when there are several, counting what it lists', () => {
        const sales = [at(createTrade(1, 5, 'Sunset', 1), 'Ann', 'Gallery'), at(createTrade(1, 4, 'Dusk', 1), 'Bob', 'Maps'), at(createTrade(1, 3, 'Dusk', 1), 'Bob', 'Maps')];
        expect(salesSearch({ sales })).toEqual({ name: 'Dusk', shop: undefined, count: 2 });
    });

    test('searches in its shop when all its trades with stock are there', () => {
        const sales = [at(createTrade(1, 5, 'Purple Bundle', 1), 'Ann', 'Gallery'), at(createTrade(2, 9, 'Purple Bundle', 1), 'ann', 'Gallery'), at(createTrade(1, 4, 'Purple Bundle', 0), 'Bob', 'Maps')];
        expect(salesSearch({ sales })).toEqual({ name: 'Purple Bundle', shop: { owner: 'Ann', shop: 'Gallery' }, count: 2 });
    });

    test('has none for a picture no shop has in stock: the search lists no trade without stock', () => {
        expect(salesSearch({ sales: [] })).toBeUndefined();
        expect(salesSearch({ sales: [createTrade(1, 5, 'Sunset', 0)] })).toBeUndefined();
    });
});

describe('salesSearch counting what the search lists', () => {
    test('a name only the picture\'s trades have needs no shop: the search is the name alone', () => {
        const sales = [at(createTrade(1, 5, 'Golden Raccoon', 1), 'Ann', 'Single Ladies'), at(createTrade(1, 6, 'Golden Raccoon', 2), 'Ann', 'Single Ladies')];
        expect(salesSearch({ sales }, indexListedSales([...sales, at(createTrade(1, 5, 'Sunset', 1), 'Bob', 'Maps')]))).toEqual({ name: 'Golden Raccoon', shop: undefined, count: 2 });
    });

    test('counts every trade with stock the search finds by its name, in its shop: the shop\'s other maps of that name too', () => {
        const own = at(createTrade(1, 5, 'Tomie', 1), 'Ann', 'Gallery');
        const other = at(createTrade(1, 7, 'Tomie', 2), 'Ann', 'Gallery');
        const elsewhere = at(createTrade(1, 7, 'Tomie', 2), 'Bob', 'Maps');
        const listed = indexListedSales([own, other, elsewhere, at(createTrade(1, 7, 'Tomie', 0), 'Ann', 'Gallery')]);
        expect(salesSearch({ sales: [own] }, listed)).toEqual({ name: 'Tomie', shop: { owner: 'Ann', shop: 'Gallery' }, count: 2 });
    });

    test('finds a named bundle by its seller\'s name', () => {
        const bundle: Trade = { ...at(createTrade(1, 5, 'Bundle', 1), 'Ann', 'Gallery'), resultLabel: 'Deck of Cards', resultText: 'bundle deck of cards' };
        expect(salesSearch({ sales: [bundle] }, indexListedSales([bundle]))).toEqual({ name: 'Deck of Cards', shop: undefined, count: 1 });
    });
});

describe('describeSales', () => {
    test('counts the trades in words', () => {
        expect(describeSales({ count: 1 })).toBe('1 trade');
        expect(describeSales({ count: 2 })).toBe('2 trades');
    });
});