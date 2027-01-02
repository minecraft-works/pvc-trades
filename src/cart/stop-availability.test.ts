import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { createSoldOutCheck } from './stop-availability.js';

const bought = createTrade(1, 10, 'Elytra', 3);

describe('createSoldOutCheck', () => {
    test('a stop whose shop still sells the item is not sold out, whatever its price now', () => {
        const isSoldOut = createSoldOutCheck(() => [{ ...createTrade(1, 12, 'Elytra', 2) }]);
        expect(isSoldOut(bought)).toBe(false);
    });

    test('is sold out when the shop stopped selling it, its stock ran out, or its chest is full', () => {
        const otherItem = createTrade(1, 10, 'Beacon', 3);
        expect(createSoldOutCheck(() => [otherItem])(bought)).toBe(true);
        expect(createSoldOutCheck(() => [{ ...bought, stock: 0 }])(bought)).toBe(true);
        expect(createSoldOutCheck(() => [{ ...bought, chestFull: true }])(bought)).toBe(true);
    });

    test('another shop selling the item does not count: the stop is at its own shop', () => {
        const elsewhere = { ...bought, x: 500 };
        expect(createSoldOutCheck(() => [elsewhere])(bought)).toBe(true);
    });

    test('tells nothing before the shop data is in', () => {
        expect(createSoldOutCheck(() => [])(bought)).toBe(false);
    });

    test('reads each shop data once, and a new one again', () => {
        let trades: readonly Trade[] = [bought];
        const isSoldOut = createSoldOutCheck(() => trades);
        expect(isSoldOut(bought)).toBe(false);
        trades = [{ ...bought, stock: 0 }];
        expect(isSoldOut(bought)).toBe(true);
    });
});
