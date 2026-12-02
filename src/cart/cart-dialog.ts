/**
 * Cart dialog: the cart's items with quantity controls, the shopping list
 * and the route timeline's stop completion.
 *
 * The route itself is computed in cart-route.ts, cart-wide actions and the
 * badge live in cart-actions.ts and timeline stops in route-timeline.ts.
 *
 * @module cart/cart-dialog
 */

import { html, nothing, render } from 'lit-html';

import { CSS_CLASSES, DIALOG_IDS } from '../constants.js';
import { formatQuantity } from '../formatting.js';
import { getElement } from '../rendering/dom.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { aggregateShoppingList } from '../routing/navigation-helpers.js';
import { cartStore, navigationStore } from '../stores/index.js';
import { formatTradeCost } from '../trade-cost.js';
import { getTradeKey } from '../trade-key.js';
import type { RouteStop, Trade } from '../types.js';
import { refreshCartButtonStates } from './cart-actions.js';
import { syncNavProgressWithCart } from './cart-route.js';
import { createRouteTimeline } from './route-timeline.js';

/** Late-bound dependencies for cart dialog UI */
export interface CartDialogDeps {
    /** Re-render navigate tab after stop completion toggle */
    renderNavigateTab: () => void;
    /** Recalculate route from player position */
    recalculateRouteFromPlayer: () => void;
    /** Update player-to-next line on map */
    updatePlayerToNextLine: () => void;
    /** Update live distance display */
    updateLiveDistance: () => void;
    /** Open shop map dialog for a location */
    openShopMap: (x: number, y: number, z: number, world: string) => void;
    /** Set the mapOpenedFromCart flag in main.ts */
    setMapOpenedFromCart: () => void;
}

/** Public API returned by createCartDialogHandler */
export interface CartDialogHandler {
    /** Render the cart dialog contents */
    renderCartDialog: () => void;
    /** Toggle completion status of a route stop */
    toggleStopCompletion: (stop: RouteStop, route: RouteStop[]) => void;
    /** Create a timeline stop element */
    createTimelineStop: (
        stop: RouteStop,
        stopIndex: number,
        route: RouteStop[],
        previousStop: RouteStop | undefined,
        forNavPanel?: boolean,
    ) => HTMLElement;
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
 * @param deps Late-bound callbacks from main.ts
 * @returns Handler object with cart rendering and stop management functions
 */
export function createCartDialogHandler(deps: CartDialogDeps): CartDialogHandler {
    const createStop = createRouteTimeline({
        toggleStopCompletion,
        showOnMap: (stop, y) => {
            deps.setMapOpenedFromCart();
            getElement<HTMLDialogElement>(DIALOG_IDS.CART).close();
            deps.openShopMap(stop.x, y, stop.z, stop.world);
        },
    });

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
            cartStore.remove(trade);
            refreshCartButtonStates();
            renderCartDialog();
        };
        render(html`
            <span class="cart-item-info">
                <strong>${formatQuantity(trade.resultAmount, trade.resultName)}</strong>
                <span class="cart-item-cost">← ${formatTradeCost(trade)}</span>
                ${shopName ? html`<span class="cart-item-shop">${shopName}</span>` : nothing}
            </span>
            <span class="cart-item-controls">
                <button type="button" class="qty-btn qty-minus" aria-label="Decrease quantity" @click=${onMinus}>−</button>
                <span class="qty-display">${quantity}</span>
                <button type="button" class="qty-btn qty-plus" aria-label="Increase quantity" @click=${onPlus}>+</button>
                <button type="button" class="icon-button remove-btn" aria-label="Remove from cart" title="Remove" @click=${onRemove}>${icon('close')}</button>
            </span>
        `, itemElement);

        return itemElement;
    }

    function toggleStopCompletion(stop: RouteStop, route: RouteStop[]): void {
        if (stop.type !== 'shop' || !stop.cartItem) { return; }

        const key = getTradeKey(stop.cartItem.trade);

        if (navigationStore.progress.completedKeys.has(key)) {
            navigationStore.unmarkStopComplete(key);
        } else {
            navigationStore.markStopComplete(key);
        }

        syncNavProgressWithCart(route);

        renderCartDialog();
        deps.renderNavigateTab();

        if (navigationStore.isActive) {
            deps.recalculateRouteFromPlayer();
            deps.updatePlayerToNextLine();
            deps.updateLiveDistance();
        }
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
        toggleStopCompletion,
        createTimelineStop: (stop, stopIndex, route, _previousStop, forNavPanel) => createStop(stop, stopIndex, route, forNavPanel),
    };
}
