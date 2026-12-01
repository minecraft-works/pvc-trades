/**
 * The watchlist, the daily deals dashboard and the shop map dialog, and the
 * header buttons that open the dialogs.
 *
 * @module app/dialogs-setup
 */

import { DIALOG_IDS, SELECTORS } from '../constants.js';
import type { DashboardUIHandler } from '../dashboard/dashboard-ui.js';
import { setupDialogBackdropClose } from '../dialogs/index.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import { createFavoritesUIHandler } from '../favorites/index.js';
import type { ShopMapDialogHandler } from '../map/index.js';
import { createShopMapDialogHandler } from '../map/index.js';
import { summarizeOwner, summarizeShopAt } from '../search/shop-filter.js';
import { favoritesStore, getConfig } from '../stores/index.js';
import type { App, Dashboard } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { getElement } from './dom.js';
import { loadOnce } from './load-once.js';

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
 * Create the daily deals dashboard: its code and the snapshot store load on
 * demand (app/dashboard-setup.ts) when it is first shown
 * @param app - The app's handlers
 * @returns Shows and updates the dashboard
 */
export function createDashboard(app: App): Dashboard {
    let ui: DashboardUIHandler | undefined;
    const load = loadOnce(() => import('./dashboard-setup.js'));
    return {
        show: (options) => {
            // The data of this moment: a refresh may land while the code loads
            const start = { ...options, trades: app.dataLoader.getAllTrades(), getDeviation: app.dataLoader.getDeviation() };
            load().then(({ createDashboardUI }) => {
                ui ??= createDashboardUI(app);
                ui.showDashboard(start);
            }).catch((error: unknown) => { console.warn('Failed to load the dashboard:', error); });
        },
        update: () => { ui?.update(); },
    };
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
 * Set up the dialogs opened from the header: exchange rates, dashboard and map
 * @param app - The app's handlers
 */
export function setupDialogs(app: App): void {
    // Matrix dialog
    setupDialogBackdropClose(getElement<HTMLDialogElement>(DIALOG_IDS.MATRIX));
    getElement('open-matrix').addEventListener('click', () => {
        void app.exchangeRates.open();
    });

    // Dashboard toggle (the button shows once the dashboard has something to show)
    document.querySelector('#open-dashboard')?.addEventListener('click', () => {
        document.querySelector('#deals-dashboard')?.classList.toggle('hidden');
    });

    // Map dialog
    const mapDialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (mapDialog) {
        setupDialogBackdropClose(mapDialog);
    }

    // Cart dialog (opened from the cart button and the map, see openCartDialog)
    setupDialogBackdropClose(getElement<HTMLDialogElement>(DIALOG_IDS.CART));
}
