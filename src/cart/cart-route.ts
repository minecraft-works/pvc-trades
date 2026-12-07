/**
 * The cart as a route: stops in visiting order, all stops for display, and
 * navigation progress kept in step with the cart.
 *
 * @module cart/cart-route
 */

import { isNether } from '../map/worlds.js';
import { toOverworldEquivalent } from '../routing/route-distance.js';
import { computeOptimalOrder } from '../routing/route-optimizer.js';
import { cartStore, navigationStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';
import type { CartItem, RouteStop } from '../types.js';

/** Origin point for route optimization */
export interface RouteOrigin {
    x: number;
    z: number;
    world: string;
}

/**
 * The route stop of a cart item's shop
 * @param item - Cart item
 * @returns Shop stop with its overworld-equivalent display coordinates
 */
function toShopStop(item: CartItem): RouteStop {
    const displayCoords = toOverworldEquivalent(item.trade.x, item.trade.z, item.trade.world);
    return {
        type: 'shop',
        x: item.trade.x,
        y: item.trade.y,
        z: item.trade.z,
        world: item.trade.world,
        displayX: displayCoords.x,
        displayZ: displayCoords.z,
        isNether: isNether(item.trade.world),
        cartItem: item,
    };
}

/**
 * Compute optimal route using nearest-neighbor + 2-opt optimization
 *
 * @param origin - Optional starting position (defaults to 0,0 in overworld)
 * @param excludeCompleted - If true, exclude items marked as collected
 * @returns Array of RouteStop objects in optimized visit order
 */
export function computeRoute(origin?: RouteOrigin, excludeCompleted = false): RouteStop[] {
    if (cartStore.isEmpty) { return []; }

    // Filter cart items: exclude qty=0 and optionally completed items
    let activeItems = cartStore.items.filter(item => item.quantity > 0);
    if (excludeCompleted) {
        activeItems = activeItems.filter(item => !navigationStore.progress.completedKeys.has(getTradeKey(item.trade)));
    }

    if (activeItems.length === 0) { return []; }

    const points = activeItems.map(item => ({
        x: item.trade.x,
        z: item.trade.z,
        world: item.trade.world,
    }));

    return computeOptimalOrder(points, origin).flatMap(index => {
        const item = activeItems[index];
        return item ? [toShopStop(item)] : [];
    });
}

/**
 * Get all cart items as RouteStops (for display purposes – includes completed items).
 * Completed items are included but can be identified via navProgress.completedKeys.
 * @returns Array of RouteStop objects for all active (non-zero) cart items
 */
export function getAllCartStops(): RouteStop[] {
    return cartStore.items.filter(item => item.quantity > 0).map(item => toShopStop(item));
}

/**
 * The route's shop stops not yet marked complete
 * @param route - Route stops in visiting order
 * @returns The open stops, in the same order
 */
export function getRemainingStops(route: readonly RouteStop[]): RouteStop[] {
    const { completedKeys } = navigationStore.progress;
    return route.filter(stop => stop.cartItem !== undefined && !completedKeys.has(getTradeKey(stop.cartItem.trade)));
}

/**
 * Sync navigation progress with current cart.
 * Removes completed keys for items no longer in cart, recalculates current index.
 * @param route - Current ordered list of route stops
 */
export function syncNavProgressWithCart(route: RouteStop[]): void {
    // Keys of every item still in the cart: a partial route must not drop completed stops
    const currentShopKeys = new Set(
        getAllCartStops().flatMap(stop => stop.cartItem ? [getTradeKey(stop.cartItem.trade)] : []),
    );

    // Get currently completed keys that are still valid
    const validCompleted = new Set(
        [...navigationStore.progress.completedKeys].filter(key => currentShopKeys.has(key)),
    );

    // Find first non-completed shop stop index
    let currentIndex = 0;
    for (let index = 0; index < route.length; index++) {
        const stop = route[index];
        if (stop?.type === 'shop' && stop.cartItem) {
            const key = getTradeKey(stop.cartItem.trade);
            if (!validCompleted.has(key)) {
                currentIndex = index;
                break;
            }
        }
        // If we reach the end, all are completed
        if (index === route.length - 1) {
            currentIndex = route.length;
        }
    }

    // Update store with synced progress
    navigationStore.syncProgress(validCompleted, currentIndex);
}

/**
 * Get status for a route stop based on navigation progress
 * @param stop - The route stop to evaluate
 * @param stopIndex - Index of this stop in the route array
 * @returns 'completed', 'current', or 'pending'
 */
export function getStopStatus(stop: RouteStop, stopIndex: number): 'completed' | 'current' | 'pending' {
    if (stop.type === 'portal') {
        if (stopIndex < navigationStore.progress.currentIndex) { return 'completed'; }
        if (stopIndex === navigationStore.progress.currentIndex) { return 'current'; }
        return 'pending';
    }

    if (stop.cartItem) {
        const key = getTradeKey(stop.cartItem.trade);
        if (navigationStore.progress.completedKeys.has(key)) { return 'completed'; }
        if (stopIndex === navigationStore.progress.currentIndex) { return 'current'; }
    }

    return 'pending';
}
