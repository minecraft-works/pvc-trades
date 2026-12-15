import { beforeEach, describe, expect, test } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { AlertPriceStore } from './alert-price-store.js';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    },
});

describe('AlertPriceStore', () => {
    beforeEach(() => { storage.clear(); });

    test('saves and loads reference prices and the check time', () => {
        const store = new AlertPriceStore();
        store.save({ checkedAt: 5, prices: new Map([['elytra|diamond', { price: 13, seenAt: 3 }]]) });
        expect(JSON.parse(storage.get(STORAGE_KEYS.ALERT_PRICES) ?? '')).toEqual({ v: 1, checkedAt: 5, prices: [['elytra|diamond', 13, 3]] });
        const loaded = new AlertPriceStore().load();
        expect(loaded.checkedAt).toBe(5);
        expect([...loaded.prices]).toEqual([['elytra|diamond', { price: 13, seenAt: 3 }]]);
    });

    test.each([
        ['nothing saved', undefined],
        ['broken JSON', '{'],
        ['another version', JSON.stringify({ v: 2, prices: [] })],
        ['wrong shape', JSON.stringify({ v: 1, prices: [['a', 'cheap', 1]] })],
        ['a price of zero', JSON.stringify({ v: 1, prices: [['a', 0, 1]] })],
    ])('starts empty with %s', (_case, value) => {
        if (value !== undefined) { storage.set(STORAGE_KEYS.ALERT_PRICES, value); }
        const loaded = new AlertPriceStore().load();
        expect(loaded.checkedAt).toBeUndefined();
        expect(loaded.prices.size).toBe(0);
    });

    test('a failing write is ignored', () => {
        const store = new AlertPriceStore();
        const setItem = localStorage.setItem.bind(localStorage);
        Object.assign(localStorage, { setItem: () => { throw new Error('QuotaExceededError'); } });
        expect(() => { store.save({ prices: new Map([['a', { price: 1, seenAt: 1 }]]) }); }).not.toThrow();
        Object.assign(localStorage, { setItem });
    });
});
