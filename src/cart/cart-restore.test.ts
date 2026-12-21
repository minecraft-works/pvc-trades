import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import { getTradeKey } from '../trade-key.js';
import type { CartItem } from './cart-item.js';
import { type CartSnapshot, describeBought, describeRemoval, getRemovedLines, restoreLines, restoreProgress } from './cart-restore.js';

const elytra = createTrade(1, 32, 'Elytra', 5);
const sword = createTrade(1, 20, 'Diamond Sword', 5);
const pearls = createTrade(16, 4, 'Ender Pearl', 5);
const torches = createTrade(64, 1, 'Torch', 5);
const line = (trade: CartItem['trade'], quantity: number): CartItem => ({ trade, quantity });
const names = (items: readonly CartItem[]): string[] => items.map(item => `${item.quantity} ${item.trade.resultName}`);
const snapshot = (items: readonly CartItem[], completed: readonly string[] = [], currentIndex = 0): CartSnapshot =>
    ({ completedKeys: new Set(completed), currentIndex, items });

describe('restoreLines', () => {
    const before = [line(elytra, 2), line(sword, 1), line(pearls, 3)];

    test('puts a removed line back at its place with its quantity', () => {
        const after = [line(elytra, 2), line(pearls, 3)];
        const removed = getRemovedLines(snapshot(before), snapshot(after));
        expect(names(removed)).toEqual(['1 Diamond Sword']);
        expect(names(restoreLines(after, before, removed))).toEqual(['2 Elytra', '1 Diamond Sword', '3 Ender Pearl']);
        expect(names(restoreLines([line(pearls, 3)], before, [line(elytra, 2)]))).toEqual(['2 Elytra', '3 Ender Pearl']);
    });

    test('brings back a cleared cart in order, after which lines added since follow', () => {
        const removed = getRemovedLines(snapshot(before), snapshot([]));
        expect(names(restoreLines([line(torches, 1)], before, removed))).toEqual(['2 Elytra', '1 Diamond Sword', '3 Ender Pearl', '1 Torch']);
    });

    test('keeps changes made since and only restores what this removal took', () => {
        const removed = [line(sword, 1)];
        // The elytra's quantity changed and the pearls were removed by another action since
        expect(names(restoreLines([line(elytra, 5)], before, removed))).toEqual(['5 Elytra', '1 Diamond Sword']);
        // A removed line added again keeps its new quantity
        expect(names(restoreLines([line(elytra, 2), line(pearls, 3), line(sword, 4)], before, removed))).toEqual(['2 Elytra', '3 Ender Pearl', '4 Diamond Sword']);
    });
});

describe('restoreProgress', () => {
    const elytraKey = getTradeKey(elytra);
    const swordKey = getTradeKey(sword);
    const items = [line(elytra, 1), line(sword, 1)];

    test('restores the collected stops and the current stop a cleared cart reset', () => {
        const before = snapshot(items, [elytraKey], 1);
        const after = snapshot([]);
        expect(restoreProgress(after, before, after)).toEqual({ completedKeys: new Set([elytraKey]), currentIndex: 1 });
    });

    test('marks a removed collected stop again and keeps a current stop that moved since', () => {
        const before = snapshot(items, [swordKey], 0);
        const after = snapshot([line(elytra, 1)], [swordKey], 0);
        const current = { completedKeys: new Set<string>(), currentIndex: 1 };
        expect(restoreProgress(current, before, after)).toEqual({ completedKeys: new Set([swordKey]), currentIndex: 1 });
    });
});

describe('describeRemoval', () => {
    test('names a removed line, and counts a cleared cart', () => {
        expect(describeRemoval([line(elytra, 1)])).toBe('Removed 1× Elytra');
        expect(describeRemoval([line(pearls, 3)])).toBe('Removed 16× Ender Pearl (quantity 3)');
        expect(describeRemoval([line(elytra, 1), line(sword, 2)])).toBe('Cleared the cart (2 trades)');
    });
});

describe('describeBought', () => {
    test('names a bought line with all it brought, and counts several', () => {
        expect(describeBought([line(pearls, 3)])).toBe('Bought 48× Ender Pearl: off your cart');
        expect(describeBought([line(elytra, 1), line(sword, 2)])).toBe('Bought 2 trades: off your cart');
    });
});
