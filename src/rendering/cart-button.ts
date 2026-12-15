/**
 * The row buttons at either end of a trade row: the + that adds the trade to
 * the cart and the ★ that watches it. Both pop their glyph when clicked.
 *
 * @module rendering/cart-button
 */

import { CART_BUTTON } from '../constants/thresholds.js';
import { cartStore } from '../stores/index.js';
import type { Trade } from '../types.js';

/**
 * Pop a row button's glyph for a moment (the `added` class, see trade-table.css)
 * @param button - The ★ or + button of a row
 */
export function flashRowButton(button: HTMLElement): void {
    button.classList.add('added');
    setTimeout(() => { button.classList.remove('added'); }, CART_BUTTON.ADDED_FLASH_MS);
}

/**
 * Context-menu handler for a row's cart button: a right-click takes one off the
 * cart. Touch and the keyboard's menu key still get the row's menu.
 * @param trade - The row's trade
 * @returns Handler that removes one of the trade from the cart
 */
export function createRemoveFromCartHandler(trade: Trade): (event: MouseEvent) => void {
    return (event: MouseEvent): void => {
        const pointerType = event instanceof PointerEvent ? event.pointerType : '';
        if (pointerType !== 'mouse' && pointerType !== 'pen') { return; }
        event.preventDefault();
        event.stopPropagation();
        const cartButton = event.currentTarget;
        const item = cartStore.find(trade);
        if (!(cartButton instanceof HTMLElement) || !item) { return; }
        if (item.quantity > 1) {
            cartStore.updateQuantity(trade, -1);
        } else {
            cartStore.remove(trade);
            cartButton.classList.remove('in-cart');
        }
        flashRowButton(cartButton);
    };
}

/**
 * Click handler for a row's cart button
 * @param trade - The row's trade
 * @returns Handler that adds the trade and marks the button
 */
export function createAddToCartHandler(trade: Trade): (event: Event) => void {
    return (event: Event): void => {
        event.stopPropagation();
        const cartButton = event.currentTarget;
        if (!(cartButton instanceof HTMLElement)) { return; }
        cartStore.add(trade);
        cartButton.classList.add('in-cart');
        flashRowButton(cartButton);
    };
}
