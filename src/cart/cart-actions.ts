/**
 * Cart-wide actions and the cart state shown outside the dialog: the badge
 * and the in-cart state of the table's + buttons.
 *
 * @module cart/cart-actions
 */

import { createReportingUse } from '../app/lazy-feature.js';
import { loadOnceKeeping } from '../app/load-once.js';
import { cartStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';

/** Removing cart lines with an Undo toast (cart-undo.ts), loaded when the cart opens or on the first removal */
export const cartUndo = loadOnceKeeping(() => import('./cart-undo.js'));
/** Run work with the cart's undoable removals: at once when loaded, else after the load (a failure is toasted) */
export const useCartUndo = createReportingUse(cartUndo, 'the cart');

/** Update the cart badge count */
export function updateCartBadge(): void {
    const badge = document.querySelector('#cart-badge');
    if (badge) {
        const count = cartStore.totalQuantity;
        badge.textContent = count > 0 ? String(count) : '';
        badge.classList.toggle('hidden', count === 0);
    }
}

/**
 * Refresh the in-cart state and the quantity badge of all visible cart buttons.
 * Runs on every cart change, so the rows always show what the cart holds.
 */
export function refreshCartButtonStates(): void {
    const buttons = document.querySelectorAll<HTMLElement>('.add-to-cart-btn[data-trade-key]');
    const quantities = new Map(cartStore.items.map(item => [getTradeKey(item.trade), item.quantity]));

    for (const button of buttons) {
        const key = button.dataset['tradeKey'];
        if (!key) { continue; }
        button.classList.toggle('in-cart', quantities.has(key));
        setCartQuantityBadge(button, quantities.get(key) ?? 0);
    }
}

/**
 * Show how many of a row's trade are in the cart on its button (the `data-qty` badge)
 * @param button - The row's cart button
 * @param quantity - Quantity in the cart; no badge for zero
 */
function setCartQuantityBadge(button: HTMLElement, quantity: number): void {
    if (quantity > 0) {
        button.dataset['qty'] = String(quantity);
    } else {
        Reflect.deleteProperty(button.dataset, 'qty');
    }
}

/**
 * Remove items with zero quantity from cart.
 * Called when cart dialog is closed.
 */
export function cleanupZeroQuantityItems(): void {
    if (cartStore.cleanupZeroQuantity()) {
        refreshCartButtonStates();
    }
}

/** Clear the entire cart and reset navigation progress; a toast offers to undo it */
export function clearCart(): void {
    useCartUndo((undo) => { undo.clearCart(); });
}
