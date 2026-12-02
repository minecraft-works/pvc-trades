/**
 * The watchlist and the shop map dialog, and the header buttons that open
 * the dialogs.
 *
 * @module app/dialogs-setup
 */

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import { setupDialogBackdropClose } from '../dialogs/index.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import { createFavoritesUIHandler } from '../favorites/index.js';
import type { ShopMapDialogHandler } from '../map/index.js';
import { createShopMapDialogHandler } from '../map/index.js';
import { summarizeOwner, summarizeShopAt } from '../search/shop-filter.js';
import { favoritesStore, getConfig } from '../stores/index.js';
import type { App } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { getElement } from './dom.js';

/**
 * Load the watchlist and create its UI
 * @param app - The app's handlers
 * @returns The watchlist UI handler
 */
export function createFavorites(app: App): FavoritesUIHandler {
    favoritesStore.load();
    const favoritesUI = createFavoritesUIHandler({
        favoritesStore,
        triggerSearch: app.search.triggerSearch,
        getItemNames: () => app.quickSearch.getSuggestionNames('want'),
        dataLoader: app.dataLoader,
    });
    favoritesUI.setupFavoritesDialog();
    favoritesUI.updateFavoritesBadge();
    return favoritesUI;
}

/**
 * Create the shop map dialog
 * @param app - The app's handlers
 * @returns The shop map dialog handler
 */
export function createShopMap(app: App): ShopMapDialogHandler {
    return createShopMapDialogHandler({
        onCloseFromCart: () => { openCartDialog(app, false); },
        isOpenedFromCart: () => app.mapOpenedFromCart,
        clearOpenedFromCart: () => { app.mapOpenedFromCart = false; },
        getConfig: () => getConfig(),
        getShopSummary: (x, y, z, world) => summarizeShopAt(app.dataLoader.getAllTrades(), { x, y, z, world }),
        getOwnerSummary: (player) => summarizeOwner(app.dataLoader.getAllTrades(), player),
        getShopLocations: () => app.quickSearch.getShopLocations(),
        showShopTrades: (filter) => { app.quickSearch.showShopTrades(filter); },
    });
}

/**
 * Set up the dialogs opened from the header: exchange rates and map
 * @param app - The app's handlers
 */
export function setupDialogs(app: App): void {
    // Matrix dialog
    setupDialogBackdropClose(getElement<HTMLDialogElement>(DIALOG_IDS.MATRIX));
    getElement('open-matrix').addEventListener('click', () => {
        void app.exchangeRates.open();
    });

    // Map dialog
    const mapDialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (mapDialog) {
        setupDialogBackdropClose(mapDialog);
    }

    // Cart dialog (opened from the cart button and the map, see openCartDialog)
    setupDialogBackdropClose(getElement<HTMLDialogElement>(DIALOG_IDS.CART));
}
