/**
 * Unit tests for RouteProgressStore
 *
 * @module stores/route-progress-store.test
 */

import { afterEach,beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants.js';
import type { RouteStop } from '../types.js';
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

// Mock RouteStop factory
function createMockShopStop(overrides: Partial<RouteStop> = {}): RouteStop {
    return {
        type: 'shop',
        key: 'shop-100-64-200-world',
        x: 100,
        y: 64,
        z: 200,
        world: 'world',
        displayWorld: 'overworld',
        label: 'Test Shop',
        ...overrides,
    } as RouteStop;
}

function createMockPortalStop(overrides: Partial<RouteStop> = {}): RouteStop {
    return {
        type: 'portal',
        key: 'portal-0-64-0-world',
        x: 0,
        y: 64,
        z: 0,
        world: 'world',
        displayWorld: 'overworld',
        label: 'Portal',
        targetWorld: 'world_nether',
        ...overrides,
    } as RouteStop;
}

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

        test('route and worldRoute are empty', () => {
            expect(routeProgressStore.route).toEqual([]);
            expect(routeProgressStore.worldRoute).toEqual([]);
        });
    });

    // ========================================================================
    // Route Management
    // ========================================================================

    describe('setRoute', () => {
        test('sets the full route', () => {
            const route = [createMockShopStop(), createMockPortalStop()];
            routeProgressStore.setRoute(route);
            expect(routeProgressStore.route).toEqual(route);
        });

        test('replaces existing route', () => {
            const route1 = [createMockShopStop()];
            const route2 = [createMockPortalStop()];
            routeProgressStore.setRoute(route1);
            routeProgressStore.setRoute(route2);
            expect(routeProgressStore.route).toEqual(route2);
        });
    });

    describe('setWorldRoute', () => {
        test('sets the world-filtered route', () => {
            const worldRoute = [createMockShopStop()];
            routeProgressStore.setWorldRoute(worldRoute);
            expect(routeProgressStore.worldRoute).toEqual(worldRoute);
        });
    });

    describe('currentStop', () => {
        test('returns first stop when currentIndex is 0', () => {
            const stop = createMockShopStop();
            routeProgressStore.setWorldRoute([stop]);
            expect(routeProgressStore.currentStop).toBe(stop);
        });

        test('returns undefined when worldRoute is empty', () => {
            expect(routeProgressStore.currentStop).toBeUndefined();
        });

        test('returns correct stop after advancing', () => {
            const stop1 = createMockShopStop({ x: 100 });
            const stop2 = createMockShopStop({ x: 300 });
            routeProgressStore.setWorldRoute([stop1, stop2]);
            routeProgressStore.advanceToNextStop();
            expect(routeProgressStore.currentStop).toBe(stop2);
        });
    });

    describe('remainingStops', () => {
        test('returns total count when at start', () => {
            const stops = [createMockShopStop(), createMockShopStop()];
            routeProgressStore.setWorldRoute(stops);
            expect(routeProgressStore.remainingStops).toBe(2);
        });

        test('decreases after advancing', () => {
            const stops = [createMockShopStop(), createMockShopStop()];
            routeProgressStore.setWorldRoute(stops);
            routeProgressStore.advanceToNextStop();
            expect(routeProgressStore.remainingStops).toBe(1);
        });

        test('returns 0 for empty route', () => {
            expect(routeProgressStore.remainingStops).toBe(0);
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

    describe('advanceToNextStop', () => {
        test('increments currentIndex', () => {
            routeProgressStore.setWorldRoute([createMockShopStop(), createMockShopStop()]);
            expect(routeProgressStore.progress.currentIndex).toBe(0);
            routeProgressStore.advanceToNextStop();
            expect(routeProgressStore.progress.currentIndex).toBe(1);
        });

        test('does not exceed route length', () => {
            routeProgressStore.setWorldRoute([createMockShopStop()]);
            routeProgressStore.advanceToNextStop();
            routeProgressStore.advanceToNextStop();
            expect(routeProgressStore.progress.currentIndex).toBe(0); // clamped to last
        });

        test('saves progress to localStorage', () => {
            routeProgressStore.setWorldRoute([createMockShopStop(), createMockShopStop()]);
            routeProgressStore.advanceToNextStop();
            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                STORAGE_KEYS.NAV_PROGRESS,
                expect.any(String)
            );
        });
    });

    describe('setCurrentIndex', () => {
        test('sets currentIndex to specified value', () => {
            routeProgressStore.setWorldRoute([
                createMockShopStop(),
                createMockShopStop(),
                createMockShopStop()
            ]);
            routeProgressStore.setCurrentIndex(2);
            expect(routeProgressStore.progress.currentIndex).toBe(2);
        });

        test('clamps to minimum 0', () => {
            routeProgressStore.setWorldRoute([createMockShopStop()]);
            routeProgressStore.setCurrentIndex(-5);
            expect(routeProgressStore.progress.currentIndex).toBe(0);
        });

        test('clamps to maximum route length minus 1', () => {
            routeProgressStore.setWorldRoute([createMockShopStop(), createMockShopStop()]);
            routeProgressStore.setCurrentIndex(100);
            expect(routeProgressStore.progress.currentIndex).toBe(1);
        });
    });

    describe('resetProgress', () => {
        test('clears completedKeys', () => {
            routeProgressStore.markStopComplete('shop-1');
            routeProgressStore.resetProgress();
            expect(routeProgressStore.progress.completedKeys.size).toBe(0);
        });

        test('resets currentIndex to 0', () => {
            routeProgressStore.setWorldRoute([createMockShopStop(), createMockShopStop()]);
            routeProgressStore.advanceToNextStop();
            routeProgressStore.resetProgress();
            expect(routeProgressStore.progress.currentIndex).toBe(0);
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
        test('resets the route and the progress', () => {
            routeProgressStore.setRoute([createMockShopStop()]);
            routeProgressStore.setWorldRoute([createMockShopStop()]);
            routeProgressStore.markStopComplete('shop-1');

            routeProgressStore._reset();

            expect(routeProgressStore.route).toEqual([]);
            expect(routeProgressStore.worldRoute).toEqual([]);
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
