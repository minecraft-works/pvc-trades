/**
 * Unit tests for RouteProgressStore
 *
 * @module stores/route-progress-store.test
 */

import { afterEach,beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { routeProgressStore } from './route-progress-store.js';

// Mock localStorage
const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
        getItem: vi.fn((key: string) => store[key] ?? null),
        setItem: vi.fn((key: string, value: string) => {
            store[key] = value;
        }),
        removeItem: vi.fn((key: string) => {
            delete store[key];
        }),
        clear: vi.fn(() => {
            store = {};
        }),
        // Helper for tests to set values
        _setStore: (newStore: Record<string, string>) => {
            store = newStore;
        },
        _getStore: () => store,
    };
})();

vi.stubGlobal('localStorage', localStorageMock);

describe('RouteProgressStore', () => {
    beforeEach(() => {
        routeProgressStore._reset();
        localStorageMock.clear();
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('initial state', () => {
        test('progress has empty completedKeys and zero currentIndex', () => {
            expect(routeProgressStore.progress.completedKeys.size).toBe(0);
            expect(routeProgressStore.progress.currentIndex).toBe(0);
        });
    });

    // ========================================================================
    // Progress Management
    // ========================================================================

    describe('markStopComplete', () => {
        test('adds key to completedKeys', () => {
            routeProgressStore.markStopComplete('shop-1');
            expect(routeProgressStore.progress.completedKeys.has('shop-1')).toBe(true);
        });

        test('can mark multiple stops complete', () => {
            routeProgressStore.markStopComplete('shop-1');
            routeProgressStore.markStopComplete('shop-2');
            expect(routeProgressStore.progress.completedKeys.size).toBe(2);
        });

        test('saves progress to localStorage', () => {
            routeProgressStore.markStopComplete('shop-1');
            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                STORAGE_KEYS.NAV_PROGRESS,
                expect.any(String)
            );
        });
    });

    describe('unmarkStopComplete', () => {
        test('removes key from completedKeys', () => {
            routeProgressStore.markStopComplete('shop-1');
            routeProgressStore.unmarkStopComplete('shop-1');
            expect(routeProgressStore.progress.completedKeys.has('shop-1')).toBe(false);
        });

        test('handles unmarking non-existent key gracefully', () => {
            routeProgressStore.unmarkStopComplete('non-existent');
            expect(routeProgressStore.progress.completedKeys.size).toBe(0);
        });
    });

    describe('syncProgress', () => {
        test('updates completedKeys and currentIndex', () => {
            const validKeys = new Set(['shop-1', 'shop-2']);
            routeProgressStore.syncProgress(validKeys, 5);
            expect(routeProgressStore.progress.completedKeys).toEqual(validKeys);
            expect(routeProgressStore.progress.currentIndex).toBe(5);
        });

        test('saves progress to localStorage', () => {
            routeProgressStore.syncProgress(new Set(['shop-1']), 2);
            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                STORAGE_KEYS.NAV_PROGRESS,
                expect.any(String)
            );
        });
    });

    describe('resetProgress', () => {
        test('clears completedKeys', () => {
            routeProgressStore.markStopComplete('shop-1');
            routeProgressStore.resetProgress();
            expect(routeProgressStore.progress.completedKeys.size).toBe(0);
        });
    });

    // ========================================================================
    // Persistence
    // ========================================================================

    describe('loadProgress', () => {
        test('loads progress from localStorage', () => {
            const storedProgress = {
                completedKeys: ['shop-1', 'shop-2'],
                currentIndex: 3
            };
            localStorageMock._setStore({
                [STORAGE_KEYS.NAV_PROGRESS]: JSON.stringify(storedProgress)
            });

            routeProgressStore.loadProgress();

            expect(routeProgressStore.progress.completedKeys.has('shop-1')).toBe(true);
            expect(routeProgressStore.progress.completedKeys.has('shop-2')).toBe(true);
            expect(routeProgressStore.progress.currentIndex).toBe(3);
        });

        test('handles empty localStorage gracefully', () => {
            routeProgressStore.loadProgress();
            expect(routeProgressStore.progress.completedKeys.size).toBe(0);
            expect(routeProgressStore.progress.currentIndex).toBe(0);
        });

        test('handles invalid JSON gracefully', () => {
            localStorageMock._setStore({
                [STORAGE_KEYS.NAV_PROGRESS]: 'invalid-json'
            });
            routeProgressStore.loadProgress();
            expect(routeProgressStore.progress.completedKeys.size).toBe(0);
        });
    });

    describe('_reset', () => {
        test('resets the progress', () => {
            routeProgressStore.syncProgress(new Set(['shop-1']), 2);

            routeProgressStore._reset();

            expect(routeProgressStore.progress.completedKeys.size).toBe(0);
            expect(routeProgressStore.progress.currentIndex).toBe(0);
        });
    });

    describe('onProgressChange', () => {
        test('tells the listeners after every change of the progress', () => {
            const listener = vi.fn();
            routeProgressStore.onProgressChange(listener);
            routeProgressStore.markStopComplete('shop-1');
            routeProgressStore.syncProgress(new Set(), 0);
            expect(listener).toHaveBeenCalledTimes(2);
        });
    });
});
