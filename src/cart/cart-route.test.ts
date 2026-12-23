import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';

import type { RouteStop } from '../routing/route-stop.js';
import { cartStore } from '../stores/cart-store.js';
import { navigationStore } from '../stores/navigation-store.js';
import { setRoutePlan } from '../stores/route-plan-store.js';
import { routeProgressStore } from '../stores/route-progress-store.js';
import { createTrade } from '../test-fixtures.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { CartItem } from './cart-item.js';
import { computeRoute, getAllCartStops, getRemainingStops, getRouteOrigin, getStopStatus, orderRouteItems, syncNavProgressWithCart } from './cart-route.js';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
});

// The pure test project shares modules between files: leave the stores as they were
afterAll(() => {
    cartStore.replaceAll([]);
    routeProgressStore._reset();
    setRoutePlan({ mode: 'dynamic', order: [] });
    vi.unstubAllGlobals();
});

/**
 * A shop on the X axis
 * @param name - What it sells
 * @param x - Where
 * @param world - Its world
 * @returns Trade
 */
function shopAt(name: string, x: number, world = 'overworld'): Trade {
    return { ...createTrade(1, 1, name, 5, world), x };
}

const far = shopAt('Far', 300);
const near = shopAt('Near', 100);
const nether = shopAt('Nether', 50, 'the_nether');
const key = (trade: Trade): string => getTradeKey(trade);
const names = (items: readonly CartItem[]): readonly string[] => items.map(item => item.trade.resultName);
const stopNames = (stops: readonly RouteStop[]): readonly (string | undefined)[] => stops.map(stop => stop.cartItem?.trade.resultName);

beforeEach(() => {
    storage.clear();
    routeProgressStore._reset();
    setRoutePlan({ mode: 'dynamic', order: [] });
    cartStore.replaceAll([{ trade: far, quantity: 1 }, { trade: near, quantity: 2 }, { trade: shopAt('None', 10), quantity: 0 }]);
});

describe('orderRouteItems', () => {
    test('a dynamic route visits the nearest shop first, leaving out items without a quantity', () => {
        expect(names(orderRouteItems())).toEqual(['Near', 'Far']);
        expect(names(orderRouteItems({ x: 400, z: 0, world: 'overworld' }))).toEqual(['Far', 'Near']);
    });

    test('a dynamic route puts the collected stops first', () => {
        routeProgressStore.markStopComplete(key(far));
        expect(names(orderRouteItems())).toEqual(['Far', 'Near']);
    });

    test('a static route keeps its saved order (ADR-050)', () => {
        setRoutePlan({ mode: 'static', order: [key(far), key(near)] });
        expect(names(orderRouteItems())).toEqual(['Far', 'Near']);
    });

    test('the route starts where the player was last seen, for every view of it; else at spawn', () => {
        expect(getRouteOrigin()).toBeUndefined();
        expect(names(orderRouteItems())).toEqual(['Near', 'Far']);
        navigationStore.setPlayerPosition({ x: 400, y: 64, z: 0, world: 'overworld' });
        try {
            expect(names(orderRouteItems())).toEqual(['Far', 'Near']);
            expect(stopNames(computeRoute(undefined, true))).toEqual(['Far', 'Near']);
        } finally {
            navigationStore._reset();
        }
    });
});

describe('computeRoute and getAllCartStops', () => {
    test('a Nether stop shows at its overworld place', () => {
        cartStore.replaceAll([{ trade: nether, quantity: 1 }]);
        expect(computeRoute()).toMatchObject([{ type: 'shop', x: 50, displayX: 400, isNether: true }]);
    });

    test('can leave out the collected stops; the cart stops keep them', () => {
        routeProgressStore.markStopComplete(key(near));
        expect(stopNames(computeRoute(undefined, true))).toEqual(['Far']);
        expect(stopNames(getAllCartStops())).toEqual(['Far', 'Near']);
    });

    test('an empty cart has no route', () => {
        cartStore.replaceAll([]);
        expect(computeRoute()).toEqual([]);
    });
});

describe('progress kept in step with the cart', () => {
    test('the remaining stops are the ones not collected', () => {
        routeProgressStore.markStopComplete(key(near));
        expect(stopNames(getRemainingStops(computeRoute()))).toEqual(['Far']);
    });

    test('forgets collected items no longer in the cart, and points at the first open stop', () => {
        routeProgressStore.syncProgress(new Set([key(near), key(nether)]), 0);
        const route = computeRoute();
        syncNavProgressWithCart(route);
        expect([...routeProgressStore.progress.completedKeys]).toEqual([key(near)]);
        expect(routeProgressStore.progress.currentIndex).toBe(1);
    });

    test('points past the end once every stop is collected', () => {
        routeProgressStore.syncProgress(new Set([key(near), key(far)]), 0);
        syncNavProgressWithCart(computeRoute());
        expect(routeProgressStore.progress.currentIndex).toBe(2);
    });
});

describe('getStopStatus', () => {
    test('a shop is completed when collected, current at the current index, else pending', () => {
        const route = computeRoute();
        routeProgressStore.syncProgress(new Set([key(near)]), 1);
        expect(route.map((stop, index) => getStopStatus(stop, index))).toEqual(['completed', 'current']);
        routeProgressStore.syncProgress(new Set(), 0);
        expect(route.map((stop, index) => getStopStatus(stop, index))).toEqual(['current', 'pending']);
    });

    test('a portal goes by the current index alone', () => {
        const portal: RouteStop = { type: 'portal', x: 0, y: 64, z: 0, world: 'overworld', displayX: 0, displayZ: 0, isNether: false };
        routeProgressStore.syncProgress(new Set(), 1);
        expect([0, 1, 2].map(index => getStopStatus(portal, index))).toEqual(['completed', 'current', 'pending']);
    });
});
