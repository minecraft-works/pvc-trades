/**
 * Removing cart lines with an Undo toast (a line's remove button, or Clear
 * Cart), so no single misclick loses a cart. Loaded on demand (ADR-021)
 * through `useCartUndo()` in cart-actions.ts.
 *
 * @module cart/cart-undo
 */

import { showToast } from '../rendering/toast.js';
import { cartStore } from '../stores/index.js';
import { routeProgressStore } from '../stores/route-progress-store.js';
import type { Trade } from '../types.js';
import { type CartSnapshot, describeRemoval, getRemovedLines, restoreLines, restoreProgress } from './cart-restore.js';

/**
 * Snapshot of the cart and route progress
 * @returns The cart lines and a copy of the progress
 */
function takeSnapshot(): CartSnapshot {
    const { completedKeys, currentIndex } = routeProgressStore.progress;
    return { items: cartStore.items, completedKeys: new Set(completedKeys), currentIndex };
}

/**
 * Remove cart lines, then show a toast whose Undo puts back exactly those
 * lines, with their quantities, places and route progress
 * @param change - Removes the lines
 * @param onChange - Runs after the removal and after an undo, e.g. to show the cart again
 */
function changeWithUndo(change: () => void, onChange?: () => void): void {
    const before = takeSnapshot();
    change();
    const after = takeSnapshot();
    onChange?.();
    const removed = getRemovedLines(before, after);
    if (removed.length === 0) { return; }
    showToast({
        message: describeRemoval(removed),
        action: {
            label: 'Undo',
            run: () => {
                const restored = restoreProgress(routeProgressStore.progress, before, after);
                cartStore.replaceAll(restoreLines(cartStore.items, before.items, removed));
                routeProgressStore.syncProgress(restored.completedKeys, restored.currentIndex);
                onChange?.();
            },
        },
    });
}

/**
 * Remove a line from the cart, with an Undo toast
 * @param trade - The line's trade
 * @param onChange - Runs after the removal and after an undo
 */
export function removeLine(trade: Trade, onChange: () => void): void {
    changeWithUndo(() => { cartStore.remove(trade); }, onChange);
}

/** Clear the cart and reset the route progress, with an Undo toast */
export function clearCart(): void {
    changeWithUndo(() => {
        cartStore.clear();
        routeProgressStore.resetProgress();
    });
}
