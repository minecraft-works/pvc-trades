/**
 * Cart-wide actions and the cart state shown outside the dialog: the badge
 * and the in-cart state of the table's + buttons.
 *
 * @module cart/cart-actions
 */

import { cartStore, navigationStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';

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
 * Refresh the in-cart state of all visible cart buttons.
 * Call this after cart modifications (remove, clear) to update button styling.
 */
export function refreshCartButtonStates(): void {
    const buttons = document.querySelectorAll<HTMLElement>('.add-to-cart-btn[data-trade-key]');
    const cartKeys = new Set(cartStore.items.map(item => getTradeKey(item.trade)));

    for (const button of buttons) {
        const key = button.dataset['tradeKey'];
        if (key) {
            button.classList.toggle('in-cart', cartKeys.has(key));
        }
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

/** Clear the entire cart and reset navigation progress */
export function clearCart(): void {
    cartStore.clear();
    navigationStore.resetProgress();
}
