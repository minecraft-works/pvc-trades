/**
 * A static route's order (ADR-050): the saved order holds, collected stops
 * included; a trade the cart gained since goes where it adds the least
 * walking, after the stops a flip or chain put first. Pure, used by
 * cart-route.ts.
 *
 * @module cart/static-route
 */

import { calculateRouteDistance } from '../routing/route-distance.js';
import type { RoutePoint } from '../routing/route-optimizer.js';
import { getTradeKey } from '../trade-key.js';
import type { CartItem } from './cart-item.js';

/** Where a route without a start begins: spawn */
const SPAWN: RoutePoint = { x: 0, z: 0, world: 'overworld' };

/**
 * Distance between two points, in overworld blocks
 * @param a - Point
 * @param b - Point
 * @returns Blocks
 */
function distance(a: RoutePoint, b: RoutePoint): number {
    return calculateRouteDistance(a.x, a.z, a.world, b.x, b.z, b.world);
}

/**
 * Where an item adds the least walking: the index to insert it at
 * @param route - Items in order
 * @param item - New item
 * @param first - The first index it may go at
 * @returns Index
 */
function cheapestPlace(route: readonly CartItem[], item: CartItem, first: number): number {
    let best = route.length;
    let bestCost = Infinity;
    for (let at = first; at <= route.length; at++) {
        const before = route[at - 1]?.trade ?? SPAWN;
        const after = route[at]?.trade;
        const cost = after
            ? distance(before, item.trade) + distance(item.trade, after) - distance(before, after)
            : distance(before, item.trade);
        if (cost < bestCost - 0.001) {
            bestCost = cost;
            best = at;
        }
    }
    return best;
}

/**
 * The items in a static route's order: the saved order first; a new item with
 * a place in a flip's or chain's order goes after the last such stop, in that
 * order; any other new item where it adds the least walking after those
 * @param items - Cart items to visit
 * @param saved - Trade keys in the saved order (keys no longer in the cart are skipped)
 * @returns The items in visiting order
 *
 * @example
 * orderStatic(cartStore.items, getRoutePlan().order)
 */
export function orderStatic(items: readonly CartItem[], saved: readonly string[]): CartItem[] {
    const byKey = new Map(items.map(item => [getTradeKey(item.trade), item]));
    const kept = [...new Set(saved)].flatMap(key => byKey.get(key) ?? []);
    const known = new Set(kept);
    const fresh = items.filter(item => !known.has(item));
    const lastStep = kept.findLastIndex(item => item.step !== undefined) + 1;
    const steps = fresh.filter(item => item.step !== undefined).toSorted((a, b) => (a.step ?? 0) - (b.step ?? 0));
    const route = [...kept.slice(0, lastStep), ...steps, ...kept.slice(lastStep)];
    const first = lastStep + steps.length;
    for (const item of fresh) {
        if (item.step === undefined) { route.splice(cheapestPlace(route, item, first), 0, item); }
    }
    return route;
}
