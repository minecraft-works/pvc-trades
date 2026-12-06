/**
 * The watchlist and the shop map dialog (loaded on demand, ADR-021), and the
 * header buttons that open the dialogs.
 *
 * @module app/dialogs-setup
 */

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import { setupDialogBackdropClose } from '../dialogs/index.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import { createFavoritesUIHandler } from '../favorites/index.js';
import { showToast } from '../rendering/toast.js';
import { summarizeOwner, summarizeShopAt } from '../search/shop-filter.js';
import { favoritesStore, getConfig } from '../stores/index.js';
import type { App, ShopMap } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { getElement } from './dom.js';
import { loadOnceKeeping } from './load-once.js';

const MAP_LOAD_FAILED_MESSAGE = "Couldn't load the map. Check your connection and try again.";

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
 * Create the shop map dialog; its code loads on first use
 * @param app - The app's handlers
 * @returns The shop map dialog
 */
export function createShopMap(app: App): ShopMap {
    const handler = loadOnceKeeping(async () => {
        const { createShopMapDialogHandler, getResultsMapView } = await import('./maps-lazy.js');
        return createShopMapDialogHandler({
            onCloseFromCart: () => { openCartDialog(app, false); },
            isOpenedFromCart: () => app.mapOpenedFromCart,
            clearOpenedFromCart: () => { app.mapOpenedFromCart = false; },
            getConfig: () => getConfig(),
            getShopSummary: (x, y, z, world) => summarizeShopAt(app.dataLoader.getAllTrades(), { x, y, z, world }),
            getOwnerSummary: (player) => summarizeOwner(app.dataLoader.getAllTrades(), player),
            getShopLocations: () => app.quickSearch.getShopLocations(),
            showShopTrades: (filter) => { app.quickSearch.showShopTrades(filter); },
            getResultsView: () => getResultsMapView(app),
        });
    });
    const use = (open: (shopMap: Awaited<ReturnType<typeof handler.load>>) => void): void => {
        handler.use(open, (error) => {
            console.warn('Failed to load the map:', error);
            showToast({ message: MAP_LOAD_FAILED_MESSAGE, tone: 'alert' });
        });
    };
    return {
        load: handler.load,
        open: (x, y, z, world) => { use((shopMap) => { shopMap.open(x, y, z, world); }); },
        openResults: () => { use((shopMap) => { shopMap.openResults(); }); },
    };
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
    getElement('open-results-map').addEventListener('click', () => { app.shopMapDialog.openResults(); });

    // Map dialog
    const mapDialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (mapDialog) {
        setupDialogBackdropClose(mapDialog);
    }

    // Cart dialog (opened from the cart button and the map, see openCartDialog)
    setupDialogBackdropClose(getElement<HTMLDialogElement>(DIALOG_IDS.CART));
}
