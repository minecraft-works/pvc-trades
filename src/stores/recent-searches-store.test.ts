import { beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { RECENT_SEARCHES } from '../search/recent-searches.js';
import { EMPTY_SCOPE } from '../search/scope.js';
import { RecentSearchesStore } from './recent-searches-store.js';

const storage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    },
});

describe('RecentSearchesStore', () => {
    beforeEach(() => { storage.clear(); });

    test('keeps searches across visits and forgets one', () => {
        const store = new RecentSearchesStore();
        store.record({ buy: 'sword', pay: '', scope: EMPTY_SCOPE }, 1);
        store.record({ buy: 'elytra', pay: 'diamond', scope: EMPTY_SCOPE }, 2);
        expect(new RecentSearchesStore().get()).toEqual([{ query: 'buy=elytra&pay=diamond', at: 2 }, { query: 'buy=sword', at: 1 }]);

        store.forget('buy=sword');
        expect(new RecentSearchesStore().get()).toEqual([{ query: 'buy=elytra&pay=diamond', at: 2 }]);
    });

    test('writes only when the list changes', () => {
        const store = new RecentSearchesStore();
        const setItem = vi.spyOn(localStorage, 'setItem');
        store.record({ buy: 'sword', pay: '', scope: EMPTY_SCOPE }, 1);
        store.record({ buy: 'sword', pay: '', scope: EMPTY_SCOPE }, 2);
        store.record({ buy: '', pay: '', scope: EMPTY_SCOPE }, 3);
        expect(setItem).toHaveBeenCalledTimes(1);
        setItem.mockRestore();
    });

    test.each([
        ['broken JSON', '{'],
        ['wrong shape', JSON.stringify([{ query: 1, at: 'now' }])],
    ])('starts empty with %s', (_case, value) => {
        storage.set(STORAGE_KEYS.RECENT_SEARCHES, value);
        expect(new RecentSearchesStore().get()).toEqual([]);
    });

    test('reads no more than the cap', () => {
        const saved = Array.from({ length: RECENT_SEARCHES.MAX_ENTRIES + 2 }, (_, index) => ({ query: `buy=${String(index)}`, at: index }));
        storage.set(STORAGE_KEYS.RECENT_SEARCHES, JSON.stringify(saved));
        expect(new RecentSearchesStore().get()).toHaveLength(RECENT_SEARCHES.MAX_ENTRIES);
    });

    test('a failing write keeps the searches for this visit', () => {
        const store = new RecentSearchesStore();
        const setItem = localStorage.setItem.bind(localStorage);
        Object.assign(localStorage, { setItem: () => { throw new Error('QuotaExceededError'); } });
        store.record({ buy: 'sword', pay: '', scope: EMPTY_SCOPE }, 1);
        Object.assign(localStorage, { setItem });
        expect(store.get()).toEqual([{ query: 'buy=sword', at: 1 }]);
    });
});
