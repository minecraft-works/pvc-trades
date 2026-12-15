/**
 * Unit tests for FavoritesStore
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { FavoriteItem } from '../favorites/favorite-item.js';
import { FavoritesStore } from './favorites-store.js';

// Mock localStorage
const mockLocalStorage = (() => {
    let store: Record<string, string> = {};
    return {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => { store[key] = value; },
        removeItem: (key: string) => { delete store[key]; },
        clear: () => { store = {}; },
    };
})();

Object.defineProperty(globalThis, 'localStorage', { value: mockLocalStorage });

describe('FavoritesStore', () => {
    let store: FavoritesStore;

    beforeEach(() => {
        mockLocalStorage.clear();
        store = new FavoritesStore();
    });

    describe('add', () => {
        test('adds item to favorites', () => {
            store.add('Diamond');
            expect(store.has('diamond')).toBe(true);
        });

        test('normalizes item name to lowercase', () => {
            store.add('EMERALD Block');
            expect(store.has('emerald block')).toBe(true);
        });

        test('sets addedAt timestamp', () => {
            const before = Date.now();
            store.add('Diamond');
            const after = Date.now();
            const fav = store.get('diamond');
            expect(fav?.addedAt).toBeGreaterThanOrEqual(before);
            expect(fav?.addedAt).toBeLessThanOrEqual(after);
        });

        test('persists to localStorage', () => {
            store.add('Diamond');
            const stored = JSON.parse(mockLocalStorage.getItem(STORAGE_KEYS.FAVORITES) ?? '[]') as FavoriteItem[];
            expect(stored).toHaveLength(1);
            expect(stored[0]?.itemName).toBe('diamond');
        });
    });

    describe('remove', () => {
        test('removes item from favorites', () => {
            store.add('Diamond');
            store.remove('Diamond');
            expect(store.has('diamond')).toBe(false);
        });

        test('handles case-insensitive removal', () => {
            store.add('Diamond');
            store.remove('DIAMOND');
            expect(store.has('diamond')).toBe(false);
        });

        test('does nothing for non-existent item', () => {
            store.add('Diamond');
            store.remove('Emerald');
            expect(store.has('diamond')).toBe(true);
        });
    });

    describe('clear', () => {
        test('removes every item, saves and notifies once', () => {
            store.add('Diamond');
            store.add('Emerald');
            const callback = vi.fn();
            store.onChange(callback);
            store.clear();
            expect(store.getAll()).toEqual([]);
            expect(callback).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem(STORAGE_KEYS.FAVORITES)).toBe('[]');
        });

        test('stays quiet for an empty watchlist', () => {
            const callback = vi.fn();
            store.onChange(callback);
            store.clear();
            expect(callback).not.toHaveBeenCalled();
        });
    });

    describe('has', () => {
        test('returns true for existing favorite', () => {
            store.add('Diamond');
            expect(store.has('Diamond')).toBe(true);
        });

        test('returns false for non-existent favorite', () => {
            expect(store.has('Diamond')).toBe(false);
        });

        test('is case-insensitive', () => {
            store.add('Diamond');
            expect(store.has('DIAMOND')).toBe(true);
            expect(store.has('diamond')).toBe(true);
        });
    });

    describe('get', () => {
        test('returns favorite item', () => {
            store.add('Diamond');
            const fav = store.get('diamond');
            expect(fav?.itemName).toBe('diamond');
        });

        test('returns undefined for non-existent item', () => {
            expect(store.get('diamond')).toBeUndefined();
        });
    });

    describe('getAll', () => {
        test('returns all favorites', () => {
            store.add('Diamond');
            store.add('Emerald');
            const all = store.getAll();
            expect(all).toHaveLength(2);
        });

        test('returns empty array when no favorites', () => {
            expect(store.getAll()).toHaveLength(0);
        });
    });

    describe('load', () => {
        test('loads favorites from localStorage', () => {
            const data = [{ itemName: 'diamond', addedAt: 123_456, alert: false }];
            mockLocalStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(data));
            
            store.load();
            expect(store.has('diamond')).toBe(true);
            expect(store.get('diamond')?.alert).toBe(false);
        });

        test('handles invalid localStorage data gracefully', () => {
            mockLocalStorage.setItem(STORAGE_KEYS.FAVORITES, 'invalid json');
            store.load();
            expect(store.getAll()).toHaveLength(0);
        });

        test('handles empty localStorage', () => {
            store.load();
            expect(store.getAll()).toHaveLength(0);
        });

        test('loads a watchlist with the thresholds and target prices of earlier versions, keeping them', () => {
            const legacy = [
                { itemName: 'elytra', maxDeviation: -25, addedAt: 1_700_000_000_000 },
                { itemName: 'beacon', addedAt: 1_700_000_000_001, targetPrice: { amount: -1, currency: 'diamond' }, alert: true },
            ];
            mockLocalStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(legacy));
            store.load();
            expect(store.getAll()).toHaveLength(2);
            expect(store.get('elytra')).toEqual(legacy[0]);
            expect(store.get('beacon')).toEqual(legacy[1]);
        });

        test('skips an invalid entry instead of wiping the others', () => {
            const data = [
                { itemName: 'elytra', addedAt: 1 },
                { itemName: '', addedAt: 2 },
                { itemName: 'beacon', addedAt: 'yesterday' },
                'not an entry',
                { itemName: 'trident', addedAt: 3, alert: 'yes' },
                { itemName: 'diamond', addedAt: 4, alert: false },
            ];
            mockLocalStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(data));
            store.load();
            expect(store.getAll().map(fav => fav.itemName)).toEqual(['diamond', 'elytra']);
            expect(store.get('diamond')?.alert).toBe(false);
        });

        test('keeps keys it does not know, so settings of a newer version survive a save', () => {
            const data = [{ itemName: 'elytra', addedAt: 1, futureField: 'x' }];
            mockLocalStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(data));
            store.load();
            expect(store.get('elytra')).toEqual({ itemName: 'elytra', addedAt: 1, futureField: 'x' });
            store.update('elytra', { alert: true });
            const stored = JSON.parse(mockLocalStorage.getItem(STORAGE_KEYS.FAVORITES) ?? '[]') as Record<string, unknown>[];
            expect(stored[0]).toMatchObject({ futureField: 'x', alert: true });
        });

        test('keeps the current list when the saved value is not a list', () => {
            store.add('Diamond');
            mockLocalStorage.setItem(STORAGE_KEYS.FAVORITES, '{"itemName":"elytra"}');
            store.load();
            expect(store.has('diamond')).toBe(true);
        });
    });

    describe('update (drop alerts)', () => {
        test('turns alerts on and off, persists and notifies', () => {
            store.add('Elytra');
            const callback = vi.fn();
            store.onChange(callback);
            store.update('ELYTRA', { alert: false });
            expect(store.get('elytra')?.alert).toBe(false);
            const stored = JSON.parse(mockLocalStorage.getItem(STORAGE_KEYS.FAVORITES) ?? '[]') as FavoriteItem[];
            expect(stored[0]?.alert).toBe(false);
            store.update('elytra', { alert: true });
            expect(store.get('elytra')?.alert).toBe(true);
            expect(callback).toHaveBeenCalledTimes(2);
        });

        test('ignores an item not watched', () => {
            store.update('elytra', { alert: true });
            expect(store.has('elytra')).toBe(false);
        });

        test('re-adding an item keeps its alert setting', () => {
            store.add('Elytra');
            store.update('elytra', { alert: false });
            store.add('Elytra');
            expect(store.get('elytra')?.alert).toBe(false);
        });
    });

    describe('onChange', () => {
        test('calls callback when favorite is added', () => {
            const callback = vi.fn();
            store.onChange(callback);
            store.add('Diamond');
            expect(callback).toHaveBeenCalled();
        });

        test('calls callback when favorite is removed', () => {
            const callback = vi.fn();
            store.add('Diamond');
            store.onChange(callback);
            store.remove('Diamond');
            expect(callback).toHaveBeenCalled();
        });

        test('unsubscribe stops callback from being called', () => {
            const callback = vi.fn();
            const unsubscribe = store.onChange(callback);
            store.add('Diamond');
            expect(callback).toHaveBeenCalledTimes(1);
            
            unsubscribe();
            store.add('Emerald');
            expect(callback).toHaveBeenCalledTimes(1); // Still 1, not 2
        });
    });

    describe('internal testing methods', () => {
        test('_getItemsRef returns the internal map reference', () => {
            store.add('Diamond');
            const itemsReference = store._getItemsRef();
            expect(itemsReference instanceof Map).toBe(true);
            expect(itemsReference.size).toBe(1);
        });

        test('_setItems replaces all items', () => {
            store.add('Diamond');
            store._setItems([
                { itemName: 'emerald', addedAt: Date.now() },
                { itemName: 'gold ingot', addedAt: Date.now() }
            ]);
            expect(store.getAll().length).toBe(2);
            expect(store.has('Diamond')).toBe(false);
            expect(store.has('Emerald')).toBe(true);
            expect(store.has('Gold Ingot')).toBe(true);
        });

        test('_reset clears all items and callbacks', () => {
            const callback = vi.fn();
            store.onChange(callback);
            store.add('Diamond');
            expect(callback).toHaveBeenCalledTimes(1); // Called from add
            
            store._reset();
            
            expect(store.getAll().length).toBe(0);
            store.add('Emerald'); // Should not trigger callback after reset
            expect(callback).toHaveBeenCalledTimes(1); // Still 1, not 2
        });
    });
});
