/**
 * The cart dialog: its handler, opening and closing it, clearing the cart and
 * copying the route.
 *
 * @module app/cart-setup
 */

import type { CartDialogHandler } from '../cart/index.js';
import {
    cleanupZeroQuantityItems,
    clearCart,
    createCartDialogHandler,
    refreshCartButtonStates,
} from '../cart/index.js';
import type { RouteCopyFormat } from '../cart/route-copy.js';
import { DIALOG_IDS } from '../constants.js';
import { openDialog } from '../dialogs/index.js';
import { showToast } from '../rendering/toast.js';
import { navigationStore } from '../stores/index.js';
import type { App } from './app.js';
import { restoreActiveTab } from './cart-tabs.js';
import { getElement } from './dom.js';
import { loadOnce } from './load-once.js';
import { shareCartClicked } from './share-setup.js';

/** Time the clear-cart button waits for a confirming second click */
const CLEAR_CART_CONFIRM_MS = 4000;

const loadRouteCopy = loadOnce(() => import('../cart/route-copy.js'));
/** The cheaper cart notice (ADR-041), loaded when the cart first opens */
const loadCheaperCart = loadOnce(() => import('./cheaper-cart.js'));

/**
 * Create the cart dialog handler
 * @param app - The app's handlers
 * @returns The cart dialog handler
 */
export function createCart(app: App): CartDialogHandler {
    return createCartDialogHandler({
        renderNavigateTab: () => { app.navigation.renderNavigateTab(); },
        recalculateRouteFromPlayer: () => { app.navigation.recalculateRouteFromPlayer(); },
        updatePlayerToNextLine: () => { app.navigation.updatePlayerToNextLine(); },
        updateLiveDistance: () => { app.navigation.updateLiveDistance(); },
        openShopMap: (x, y, z, world) => { app.shopMapDialog.open(x, y, z, world); },
        setMapOpenedFromCart: () => { app.mapOpenedFromCart = true; },
    });
}

/**
 * Open the cart dialog with up-to-date contents
 * @param app - The app's handlers
 * @param restoreTab - Whether to show the tab that was open last time
 */
export function openCartDialog(app: App, restoreTab: boolean): void {
    openDialog(DIALOG_IDS.CART, () => {
        app.cart.renderCartDialog();
        if (restoreTab) { restoreActiveTab(app); }
    });
    loadCheaperCart().then(({ showCheaperCart }) => { showCheaperCart(app); }).catch(() => { /* the cart works without it; tried again on the next opening */ });
}

/**
 * Wire up the cart dialog's open, close and clear buttons
 * @param app - The app's handlers
 */
export function setupCartDialog(app: App): void {
    const cartDialog = getElement<HTMLDialogElement>(DIALOG_IDS.CART);

    // Clean up zero-quantity items when cart dialog closes
    cartDialog.addEventListener('close', () => {
        cleanupZeroQuantityItems();
    });

    getElement('open-cart').addEventListener('click', () => {
        openCartDialog(app, true);
    });
    getElement('close-cart').addEventListener('click', () => {
        // Stop navigation when closing cart dialog
        if (navigationStore.isActive) {
            app.navigation.stopNavigation();
        }
        cartDialog.close();
    });
    setupClearCartButton(cartDialog);
    // One listener for the buttons that do their work in lazy code
    cartDialog.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) { return; }
        if (event.target.closest('#share-cart')) { shareCartClicked(); }
        const format = event.target.closest<HTMLButtonElement>('[data-copy-route]')?.dataset['copyRoute'];
        if (format === 'chat' || format === 'coordinates') { copyRouteClicked(format); }
    });
}

/**
 * Copy the route's open stops: called when a copy button of the Route tab is clicked
 * @param format - What to copy the route as
 */
function copyRouteClicked(format: RouteCopyFormat): void {
    loadRouteCopy().then(({ copyRoute }) => copyRoute(format)).catch((error: unknown) => {
        console.warn('Failed to copy the route:', error);
        showToast({ message: "Couldn't copy the route", tone: 'alert' });
    });
}

/**
 * Clearing the cart is destructive, so the first click asks for confirmation
 * and only a second click within a few seconds clears it.
 * @param cartDialog - The cart dialog, closed after clearing
 */
function setupClearCartButton(cartDialog: HTMLDialogElement): void {
    const button = getElement<HTMLButtonElement>('clear-cart');
    const label = button.textContent;
    let resetTimer: ReturnType<typeof setTimeout> | undefined;

    const reset = (): void => {
        clearTimeout(resetTimer);
        resetTimer = undefined;
        button.textContent = label;
        button.classList.remove('confirming');
    };

    button.addEventListener('click', () => {
        if (resetTimer === undefined) {
            button.textContent = 'Click again to clear';
            button.classList.add('confirming');
            resetTimer = setTimeout(reset, CLEAR_CART_CONFIRM_MS);
            return;
        }
        reset();
        clearCart();
        refreshCartButtonStates();
        cartDialog.close();
    });
    cartDialog.addEventListener('close', reset);
}
