/**
 * The + button of a trade row: adds the trade to the cart and flashes.
 *
 * @module rendering/cart-button
 */

import { CART_BUTTON } from '../constants.js';
import { cartStore } from '../stores/index.js';
import type { Trade } from '../types.js';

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
        cartButton.classList.add('in-cart', 'added');
        setTimeout(() => cartButton.classList.remove('added'), CART_BUTTON.ADDED_FLASH_MS);
    };
}
