/**
 * The cart dialog: its handler, opening and closing it, clearing the cart and
 * copying the route.
 *
 * @module app/cart-setup
 */

import { cartUndo } from '../cart/cart-actions.js';
import type { CartDialogHandler } from '../cart/index.js';
import {
    cleanupZeroQuantityItems,
    clearCart,
    createCartDialogHandler,
} from '../cart/index.js';
import type { RouteCopyFormat } from '../cart/route-copy.js';
import { DIALOG_IDS } from '../constants/selectors.js';
import { openDialog } from '../dialogs/index.js';
import { toastLoadFailure } from '../rendering/toast.js';
import type { App } from './app.js';
import { restoreActiveTab } from './cart-tabs.js';
import { getElement } from './dom.js';
import { loadOnce, loadOnceKeeping } from './load-once.js';
import { shareCartClicked } from './share-setup.js';

/** Time the clear-cart button waits for a confirming second click */
const CLEAR_CART_CONFIRM_MS = 4000;

const loadRouteCopy = loadOnce(() => import('../cart/route-copy.js'));
/**
 * The cheaper cart notice (ADR-041) and the tabs' slide: prefetched after the
 * first data load, so the notice is drawn as the cart opens instead of
 * arriving a moment later and pushing the lines down under the pointer
 */
const cartExtras = loadOnceKeeping(() => import('./cart-lazy.js'));

/** Load the cart's extras before the cart first opens (main.ts, after the first data load) */
export function prefetchCartExtras(): void {
    cartExtras.load().catch(() => { /* loaded again when the cart opens */ });
}

/**
 * Create the cart dialog handler
 * @returns The cart dialog handler
 */
export function createCart(): CartDialogHandler {
    return createCartDialogHandler();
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
    // At once when they are in (the notice is drawn before the dialog is painted), else once they load
    cartExtras.use(({ cartOpened }) => { cartOpened(app); }, () => { /* the cart works without them; tried again on the next opening */ });
    cartUndo.load().catch(() => { /* tried again on the first removal */ });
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
        // Navigation goes on behind the cart: End route, or the Route tab's Stop, ends it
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
    // copyRoute tells of a failed copy itself
    loadRouteCopy().then(({ copyRoute }) => copyRoute(format)).catch(toastLoadFailure('the route copy'));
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
        cartDialog.close();
    });
    cartDialog.addEventListener('close', reset);
}
