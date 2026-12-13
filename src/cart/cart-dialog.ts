/**
 * Cart dialog: the cart's items with quantity controls and the shopping list.
 *
 * The route itself is computed in cart-route.ts, cart-wide actions and the
 * badge live in cart-actions.ts, removing lines in the lazy cart-undo.ts and
 * timeline stops in route-timeline.ts (their completion is navigation's,
 * app/navigation-handlers.ts).
 *
 * @module cart/cart-dialog
 */

import { html, nothing, render } from 'lit-html';

import { CSS_CLASSES } from '../constants/selectors.js';
import { formatQuantity } from '../formatting.js';
import { getElement } from '../rendering/dom.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { getEnchantBadge } from '../rendering/trade-cells.js';
import { cartStore } from '../stores/index.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { useCartUndo } from './cart-actions.js';
import { aggregateShoppingList } from './shopping-list.js';

/** Public API returned by createCartDialogHandler */
export interface CartDialogHandler {
    /** Render the cart dialog contents */
    renderCartDialog: () => void;
}

/**
 * Fill a shopping list column with "amount× name" lines
 * @param container - The list element
 * @param totals - Amount per item name
 */
function renderTotals(container: HTMLElement, totals: ReadonlyMap<string, number>): void {
    for (const [name, amount] of totals) {
        const li = document.createElement('li');
        li.textContent = formatQuantity(amount, name);
        container.append(li);
    }
}

/**
 * Create the cart dialog handler.
 *
 * @returns Handler object with cart rendering
 */
export function createCartDialogHandler(): CartDialogHandler {
    function createCartItemElement(trade: Trade, quantity: number): HTMLElement {
        const itemElement = document.createElement('div');
        itemElement.className = 'dialog-row cart-item';

        if (quantity === 0) {
            itemElement.classList.add('zero-quantity');
        }

        const shopName = trade.shopName ?? trade.shopOwner;
        const onMinus = (): void => {
            if (quantity > 0) {
                cartStore.updateQuantity(trade, -1);
                renderCartDialog();
            }
        };
        const onPlus = (): void => {
            cartStore.updateQuantity(trade, 1);
            renderCartDialog();
        };
        const onRemove = (): void => {
            useCartUndo((undo) => { undo.removeLine(trade, renderCartDialog); });
        };
        const line = describeTradeLine(trade);
        const item = line.get;
        // Remove leads the row, as the ★ does on the watchlist: far from +, and undone from its toast.
        // A shopping line: what you buy on the left, the price of one purchase in a column on the
        // right, then the stepper with how many times; the totals under the lines add them up
        render(html`
            <button type="button" class="icon-button icon-button--danger dialog-row-lead remove-btn" aria-label="Remove ${item} from cart" title="Remove from cart" @click=${onRemove}>${icon('trash')}</button>
            <span class="dialog-row-main">
                <span class="dialog-row-title"><strong class="trade-get">${line.get}</strong>${getEnchantBadge(trade.enchantments)}</span>
                ${shopName ? html`<span class="dialog-row-meta"><span class="cart-item-shop">${shopName}</span></span>` : nothing}
            </span>
            <span class="cart-item-price" title="${line.give} each">${line.give}</span>
            <span class="dialog-stepper" role="group" aria-label="Quantity of ${item}">
                <button type="button" class="dialog-stepper-button qty-btn qty-minus" aria-label="Decrease quantity" ?disabled=${quantity === 0} @click=${onMinus}>${icon('minus')}</button>
                <span class="dialog-stepper-value qty-display">${quantity}</span>
                <button type="button" class="dialog-stepper-button qty-btn qty-plus" aria-label="Increase quantity" @click=${onPlus}>${icon('plus')}</button>
            </span>
        `, itemElement);

        return itemElement;
    }

    function renderCartDialog(): void {
        const itemsContainer = getElement('cart-items');
        const costsContainer = getElement('cart-costs');
        const gainsContainer = getElement('cart-gains');
        const clearCartButton = getElement('clear-cart');
        const isCartTabActive = document.querySelector('#tab-cart')?.classList.contains('active') ?? true;

        itemsContainer.replaceChildren();
        costsContainer.replaceChildren();
        gainsContainer.replaceChildren();

        if (cartStore.isEmpty) {
            replaceContent(itemsContainer, html`<p class="${CSS_CLASSES.CART_EMPTY}">Your cart is empty</p>`);
            clearCartButton.classList.add('hidden');
            return;
        }

        if (isCartTabActive) {
            clearCartButton.classList.remove('hidden');
        }

        for (const cartItem of cartStore.items) {
            itemsContainer.append(createCartItemElement(cartItem.trade, cartItem.quantity));
        }

        const shoppingList = aggregateShoppingList(cartStore.items);
        renderTotals(costsContainer, shoppingList.costs);
        renderTotals(gainsContainer, shoppingList.gains);
    }

    return {
        renderCartDialog,
    };
}
