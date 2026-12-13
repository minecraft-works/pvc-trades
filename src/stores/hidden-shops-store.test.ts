/**
 * Unit tests for stores/hidden-shops-store.ts
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { HiddenShop } from '../search/hidden-shops.js';
import { createTrade } from '../test-fixtures.js';
import { HiddenShopsStore } from './hidden-shops-store.js';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
});

const ANN: HiddenShop = { kind: 'owner', owner: 'Ann' };
const annTrade = { ...createTrade(1, 1, 'Sand', 5), shopOwner: 'Ann' };

describe('HiddenShopsStore', () => {
    beforeEach(() => { storage.clear(); });

    test('hides an owner once, shows it again, and tells listeners', () => {
        const store = new HiddenShopsStore();
        const changes = vi.fn();
        store.onChange(changes);
        expect(store.add(ANN)).toBe(true);
        expect(store.add({ kind: 'owner', owner: 'ann' })).toBe(false);
        expect(store.hides(annTrade)).toBe(true);
        expect(store.remove(ANN)).toBe(true);
        expect(store.remove(ANN)).toBe(false);
        expect(store.hides(annTrade)).toBe(false);
        expect(changes).toHaveBeenCalledTimes(2);
    });

    test('keeps the entries between visits and skips invalid ones', () => {
        new HiddenShopsStore().add(ANN);
        const saved: unknown = JSON.parse(storage.get(STORAGE_KEYS.HIDDEN_SHOPS) ?? '[]');
        storage.set(STORAGE_KEYS.HIDDEN_SHOPS, JSON.stringify([...(saved as unknown[]), { kind: 'owner', owner: '' }, 'junk']));
        const next = new HiddenShopsStore();
        next.load();
        expect(next.getAll()).toEqual([ANN]);
    });

    test('unreadable storage hides nothing', () => {
        storage.set(STORAGE_KEYS.HIDDEN_SHOPS, '{not json');
        const store = new HiddenShopsStore();
        store.load();
        expect(store.getAll()).toEqual([]);
    });
});
