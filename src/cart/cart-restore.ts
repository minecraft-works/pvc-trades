/**
 * Pure: undoing the removal of cart lines (a removed line or a cleared cart).
 * The cart and the route progress are snapshotted just before and just after
 * the removal; undo puts back exactly what that removal took, whatever else
 * changed since. Used by cart-undo.ts.
 *
 * @module cart/cart-restore
 */

import { formatQuantity, getResultTitle } from '../formatting.js';
import { getTradeKey } from '../trade-key.js';
import type { CartItem } from './cart-item.js';

/** The cart and route progress at one moment */
export interface CartSnapshot {
    readonly items: readonly CartItem[];
    readonly completedKeys: ReadonlySet<string>;
    readonly currentIndex: number;
}

/** The route progress to restore */
export interface RestoredProgress {
    readonly completedKeys: Set<string>;
    readonly currentIndex: number;
}

/**
 * The lines a removal took: in the cart before, gone after
 * @param before - Snapshot just before the removal
 * @param after - Snapshot just after it
 * @returns The removed lines, in cart order
 */
export function getRemovedLines(before: CartSnapshot, after: CartSnapshot): CartItem[] {
    const kept = new Set(after.items.map(item => getTradeKey(item.trade)));
    return before.items.filter(item => !kept.has(getTradeKey(item.trade)));
}

/**
 * The cart with the removed lines back, each with its quantity and at its old
 * place among the lines it stood between. Lines added since stay; a removed
 * line that is in the cart again keeps its current quantity.
 * @param current - The cart now
 * @param before - The cart just before the removal
 * @param removed - The lines the removal took
 * @returns The restored cart
 */
export function restoreLines(current: readonly CartItem[], before: readonly CartItem[], removed: readonly CartItem[]): CartItem[] {
    const result = current.map(({ trade, quantity }) => ({ trade, quantity }));
    const present = new Set(result.map(item => getTradeKey(item.trade)));
    const removedKeys = new Set(removed.map(item => getTradeKey(item.trade)));
    let position = 0;
    for (const item of before) {
        const key = getTradeKey(item.trade);
        if (removedKeys.has(key) && !present.has(key)) {
            result.splice(position, 0, { trade: item.trade, quantity: item.quantity });
            present.add(key);
        }
        if (present.has(key)) {
            // The next line of the old cart goes after this one
            position = result.findIndex(line => getTradeKey(line.trade) === key) + 1;
        }
    }
    return result;
}

/**
 * The route progress with the removed lines' stops collected again, and the
 * current stop back when the removal reset it and nothing moved it since
 * @param current - The progress now
 * @param before - Snapshot just before the removal
 * @param after - Snapshot just after it
 * @returns The progress to restore
 */
export function restoreProgress(current: Omit<CartSnapshot, 'items'>, before: CartSnapshot, after: CartSnapshot): RestoredProgress {
    const completedKeys = new Set(current.completedKeys);
    for (const item of getRemovedLines(before, after)) {
        const key = getTradeKey(item.trade);
        if (before.completedKeys.has(key)) { completedKeys.add(key); }
    }
    const untouched = current.currentIndex === after.currentIndex;
    return { completedKeys, currentIndex: untouched ? before.currentIndex : current.currentIndex };
}

/**
 * Toast text for lines that left the cart because they were bought (ticked off in the game or on the route)
 * @param removed - The lines
 * @returns e.g. "Bought 1× Elytra: off your cart", or "Bought 3 trades: off your cart"
 */
export function describeBought(removed: readonly CartItem[]): string {
    const [only] = removed;
    const what = removed.length === 1 && only ? formatQuantity(only.trade.resultAmount * only.quantity, getResultTitle(only.trade)) : `${String(removed.length)} trades`;
    return `Bought ${what}: off your cart`;
}

/**
 * Toast text for a removal
 * @param removed - The lines it took
 * @returns e.g. "Removed 1× Elytra", "Removed 1× Elytra (quantity 3)" or "Cleared the cart (3 trades)"
 */
export function describeRemoval(removed: readonly CartItem[]): string {
    const [only] = removed;
    if (removed.length === 1 && only) {
        const quantity = only.quantity > 1 ? ` (quantity ${only.quantity})` : '';
        return `Removed ${formatQuantity(only.trade.resultAmount, getResultTitle(only.trade))}${quantity}`;
    }
    return `Cleared the cart (${removed.length} trades)`;
}
