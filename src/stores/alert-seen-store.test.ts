import { beforeEach, describe, expect, test } from 'vitest';

import { STORAGE_KEYS } from '../constants.js';
import { AlertSeenStore } from './alert-seen-store.js';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    },
});

describe('AlertSeenStore', () => {
    beforeEach(() => { storage.clear(); });

    test('saves and loads announced keys and the check time', () => {
        const store = new AlertSeenStore();
        store.save({ checkedAt: 5, seen: new Map([['a', 3], ['b', 5]]) });
        expect(JSON.parse(storage.get(STORAGE_KEYS.ALERTS_SEEN) ?? '')).toEqual({ v: 1, checkedAt: 5, seen: [['a', 3], ['b', 5]] });
        const loaded = new AlertSeenStore().load();
        expect(loaded.checkedAt).toBe(5);
        expect([...loaded.seen]).toEqual([['a', 3], ['b', 5]]);
    });

    test.each([
        ['nothing saved', undefined],
        ['broken JSON', '{'],
        ['another version', JSON.stringify({ v: 2, seen: [] })],
        ['wrong shape', JSON.stringify({ v: 1, seen: [['a', 'yesterday']] })],
    ])('starts empty with %s', (_case, value) => {
        if (value !== undefined) { storage.set(STORAGE_KEYS.ALERTS_SEEN, value); }
        const loaded = new AlertSeenStore().load();
        expect(loaded.checkedAt).toBeUndefined();
        expect(loaded.seen.size).toBe(0);
    });

    test('a failing write is ignored', () => {
        const store = new AlertSeenStore();
        const setItem = localStorage.setItem.bind(localStorage);
        Object.assign(localStorage, { setItem: () => { throw new Error('QuotaExceededError'); } });
        expect(() => { store.save({ seen: new Map([['a', 1]]) }); }).not.toThrow();
        Object.assign(localStorage, { setItem });
    });
});
