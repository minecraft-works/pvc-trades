/**
 * The cart's route order (ADR-047): the items a flip or trade chain must
 * visit in sequence carry their place (`step`); the route visits them first
 * and sorts the rest by distance (cart-route.ts). Only lazy code changes the
 * order, through `cartStore.replaceAll()`.
 *
 * @module cart/route-order
 */

import { getTradeKey } from '../trade-key.js';
import type { CartItem } from './cart-item.js';

/**
 * Trade keys of the items with a place in the route order, in that order
 * @param items - Cart items
 * @returns Trade keys
 */
export function getRouteOrder(items: readonly CartItem[]): readonly string[] {
    return items.flatMap(item => (item.step === undefined ? [] : [{ key: getTradeKey(item.trade), step: item.step }]))
        .toSorted((a, b) => a.step - b.step)
        .map(entry => entry.key);
}

/**
 * The same items with a new route order: the given trades in this order, the
 * rest sorted by distance. Keys of trades not in the cart are skipped.
 * @param items - Cart items
 * @param keys - Trade keys in visiting order; empty sorts everything by distance
 * @returns New items
 *
 * @example
 * cartStore.replaceAll(withRouteOrder(cartStore.items, [buyKey, sellKey]));
 */
export function withRouteOrder(items: readonly CartItem[], keys: readonly string[]): CartItem[] {
    const steps = new Map(keys.map((key, step) => [key, step]));
    return items.map(({ trade, quantity }) => {
        const step = steps.get(getTradeKey(trade));
        return step === undefined ? { trade, quantity } : { trade, quantity, step };
    });
}

/**
 * The same items with these trades visited next, after those already in the
 * route order (a trade already in it moves to its new place)
 * @param items - Cart items
 * @param keys - Trade keys in visiting order
 * @returns New items
 */
export function appendToRouteOrder(items: readonly CartItem[], keys: readonly string[]): CartItem[] {
    const added = new Set(keys);
    return withRouteOrder(items, [...getRouteOrder(items).filter(key => !added.has(key)), ...added]);
}
