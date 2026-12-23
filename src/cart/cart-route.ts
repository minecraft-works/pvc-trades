/**
 * The cart as a route: stops in visiting order, all stops for display, and
 * navigation progress kept in step with the cart.
 *
 * @module cart/cart-route
 */

import { isNether } from '../map/worlds.js';
import { toOverworldEquivalent } from '../routing/route-distance.js';
import type { RouteStop } from '../routing/route-stop.js';
import { cartStore, navigationStore } from '../stores/index.js';
import { getRoutePlan } from '../stores/route-plan-store.js';
import { routeProgressStore } from '../stores/route-progress-store.js';
import { getTradeKey } from '../trade-key.js';
import type { CartItem } from './cart-item.js';
import { orderCartItems } from './cart-order.js';
import { orderStatic } from './static-route.js';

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
 * Where the route starts: where the player is (or was last seen while
 * navigating), else spawn. Every view of the route (the Route tab, its copy,
 * the navigation map, a static route planned now) starts from here, so they
 * list the stops in the same order: "the shortest from where you are"
 * @returns The player's last known position, else undefined (spawn)
 */
export function getRouteOrigin(): RouteOrigin | undefined {
    return navigationStore.playerPosition;
}

/**
 * The cart's items to visit (a quantity above zero) in the route's order
 * (ADR-050). Static: the saved order, collected ones in their place.
 * Dynamic: the collected ones first, then the open ones: a flip's or trade
 * chain's in their own order, the rest in the shortest order found (nearest
 * neighbour + 2-opt) from the last of those, or from the origin
 * @param origin - Where a dynamic route starts ({@link getRouteOrigin} by default)
 * @returns Items in visiting order
 */
export function orderRouteItems(origin: RouteOrigin | undefined = getRouteOrigin()): CartItem[] {
    const active = cartStore.items.filter(item => item.quantity > 0);
    const plan = getRoutePlan();
    if (plan.mode === 'static') { return orderStatic(active, plan.order); }
    const { completedKeys } = routeProgressStore.progress;
    const isDone = (item: CartItem): boolean => completedKeys.has(getTradeKey(item.trade));
    return [...active.filter(item => isDone(item)), ...orderCartItems(active.filter(item => !isDone(item)), origin)];
}

/**
 * The route through the cart, in its mode's order ({@link orderRouteItems})
 *
 * @param origin - Where a dynamic route starts ({@link getRouteOrigin} by default)
 * @param excludeCompleted - If true, exclude items marked as collected
 * @returns Array of RouteStop objects in visit order
 */
export function computeRoute(origin: RouteOrigin | undefined = getRouteOrigin(), excludeCompleted = false): RouteStop[] {
    if (cartStore.isEmpty) { return []; }
    const { completedKeys } = routeProgressStore.progress;
    const items = orderRouteItems(origin);
    return (excludeCompleted ? items.filter(item => !completedKeys.has(getTradeKey(item.trade))) : items).map(item => toShopStop(item));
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
    const { completedKeys } = routeProgressStore.progress;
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
        [...routeProgressStore.progress.completedKeys].filter(key => currentShopKeys.has(key)),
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
    routeProgressStore.syncProgress(validCompleted, currentIndex);
}

/**
 * Get status for a route stop based on navigation progress
 * @param stop - The route stop to evaluate
 * @param stopIndex - Index of this stop in the route array
 * @returns 'completed', 'current', or 'pending'
 */
export function getStopStatus(stop: RouteStop, stopIndex: number): 'completed' | 'current' | 'pending' {
    if (stop.type === 'portal') {
        if (stopIndex < routeProgressStore.progress.currentIndex) { return 'completed'; }
        if (stopIndex === routeProgressStore.progress.currentIndex) { return 'current'; }
        return 'pending';
    }

    if (stop.cartItem) {
        const key = getTradeKey(stop.cartItem.trade);
        if (routeProgressStore.progress.completedKeys.has(key)) { return 'completed'; }
        if (stopIndex === routeProgressStore.progress.currentIndex) { return 'current'; }
    }

    return 'pending';
}
