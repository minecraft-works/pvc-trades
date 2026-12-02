import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { setupTestStores } from '../test-fixtures.js';
import type { RowTrend } from '../types.js';
import { NO_TRENDS, trendStore } from './trend-store.js';

setupTestStores();

const trade = processTrade(
    { resultItem: { type: 'ELYTRA', name: '', amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: 14 }, stock: 3 },
    { shopOwner: 'Ann', location: '0, 64, 0', world: 'world', recipes: [] },
    [],
);
const down: RowTrend = { direction: 'down', percent: 12, text: '▼12%', label: 'Price down 12 %' };

describe('trendStore', () => {
    test('is settled once trends arrived', () => {
        expect(trendStore.settled).toBe(false);
        trendStore.set(NO_TRENDS, 1_800_000_000);
        expect(trendStore.settled).toBe(true);
    });

    test('finds a trade\'s pair in the window asked for, and knows which windows have trends', () => {
        trendStore.set({ ...NO_TRENDS, '24h': new Map([['elytra|diamond', down]]) }, 1_800_000_000);

        expect(trendStore.forTrade(trade, '24h')).toBe(down);
        expect(trendStore.forTrade(trade, '1h')).toBeUndefined();
        expect([trendStore.has('1h'), trendStore.has('24h'), trendStore.isEmpty]).toEqual([false, true, false]);

        trendStore.set(NO_TRENDS, undefined);
        expect(trendStore.isEmpty).toBe(true);
    });

    test('knows how long the history is only when the Worker said when it started', () => {
        trendStore.set(NO_TRENDS, 1_800_000_000, 1_799_990_000);
        expect(trendStore.history).toEqual({ since: 1_799_990_000, to: 1_800_000_000 });

        trendStore.set(NO_TRENDS, 1_800_000_000);
        expect(trendStore.history).toBeUndefined();

        trendStore.set(NO_TRENDS, undefined);
        expect(trendStore.history).toBeUndefined();
    });
});
