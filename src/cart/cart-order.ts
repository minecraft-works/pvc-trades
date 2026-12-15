/**
 * The order the route visits the cart's items in (ADR-047): items a flip or
 * trade chain added carry their place (`step`) and come first, in that order;
 * the rest is sorted by distance. Pure, used by cart-route.ts.
 *
 * @module cart/cart-order
 */

import { computeOptimalOrder, type RoutePoint } from '../routing/route-optimizer.js';
import type { CartItem } from './cart-item.js';

/**
 * Items in visiting order: those with a place in the route order first, in
 * that order, then the rest in the shortest order found (nearest neighbour +
 * 2-opt, ADR-004) from the last of those, or from the origin
 * @param items - Cart items to visit
 * @param origin - Starting position when no item has a place (defaults to 0,0 in overworld)
 * @returns The items in visiting order
 */
export function orderCartItems(items: readonly CartItem[], origin?: RoutePoint): CartItem[] {
    const fixed = items.filter(item => item.step !== undefined).toSorted((a, b) => (a.step ?? 0) - (b.step ?? 0));
    const rest = items.filter(item => item.step === undefined);
    const order = computeOptimalOrder(rest.map(item => item.trade), fixed.at(-1)?.trade ?? origin);
    return [...fixed, ...order.flatMap(index => rest[index] ?? [])];
}
