/**
 * The watchlist and the shop map dialog (loaded on demand, ADR-021), and the
 * header buttons that open the dialogs.
 *
 * @module app/dialogs-setup
 */

import { DIALOG_IDS, SELECTORS } from '../constants/selectors.js';
import { setupDialogBackdropClose } from '../dialogs/index.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import { createFavoritesUIHandler } from '../favorites/index.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { favoritesStore, getConfig } from '../stores/index.js';
import type { App, ShopMap } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { getElement } from './dom.js';
import { loadOnceKeeping } from './load-once.js';
import type { ModalMapHistory } from './modal-map-history.js';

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
        flipAlert: { dataLoader: app.dataLoader, openFlips: () => { void app.exchangeRates.open('flips', 'flips'); } },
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
    // The modal map is a history entry: Back and its ✕ close it (wired with the map's code)
    let modal: ModalMapHistory | undefined;
    const closeModal = (): void => {
        if (modal) { modal.close(); } else { document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG)?.close(); }
    };
    const handler = loadOnceKeeping(async () => {
        const { createModalMapHistory, createShopMapDialogHandler, getResultsMapView, loadLayerItems, summarizeOwner, summarizeShopAt } = await import('./maps-lazy.js');
        const shopMap = createShopMapDialogHandler({
            onCloseFromCart: () => { openCartDialog(app, false); },
            isOpenedFromCart: () => app.mapOpenedFromCart,
            clearOpenedFromCart: () => { app.mapOpenedFromCart = false; },
            getConfig: () => getConfig(),
            getShopSummary: (x, y, z, world) => summarizeShopAt(app.dataLoader.getAllTrades(), { x, y, z, world }),
            getOwnerSummary: (player) => summarizeOwner(app.dataLoader.getAllTrades(), player),
            // The shop's trades show in the trade table, whichever view the map was in (one history entry)
            showShopTrades: (filter) => { app.quickSearch.showShopTrades(filter); },
            getResultsView: (focus) => getResultsMapView(app, focus),
            loadLayers: async () => loadLayerItems(app),
            galleryLayers: () => app.views.mapLayers().map(({ id, label }) => ({ id, label })),
            inView: () => app.views.current() === 'map',

            step: (shown) => { app.views.step(shown); },
            note: (look) => { app.views.note({ look }); },
            closeModal,
        });
        modal = createModalMapHistory(app, (places, draw) => { shopMap.openPlaces(places, draw); });
        return shopMap;
    });
    const use = (open: (shopMap: Awaited<ReturnType<typeof handler.load>>) => void): void => {
        handler.use(open, toastLoadFailure('the map'));
    };
    return {
        load: handler.load,
        openShop: (x, y, z, world, title) => { use(() => { modal?.open([{ x, y, z, world, title }]); }); },
        openPlaces: (places, draw) => { use(() => { modal?.open(places, draw); }); },
        showResultsView: (request) => {
            const failed = toastLoadFailure('the map');
            handler.use((shopMap) => { shopMap.showResultsView(request); }, (error) => {
                failed(error);
                app.views.fallBack('map');
            });
        },
        restoreResultsView: (entry) => { handler.loaded()?.restoreResultsView(entry); },
        readLook: () => handler.loaded()?.readLook(),
        closeModal,
    };
}

/**
 * Set up the dialogs opened from the header: exchange rates and flips
 * @param app - The app's handlers
 */
export function setupDialogs(app: App): void {
    // openDialog() sets up their backdrop close
    for (const dialog of ['rates', 'flips'] as const) {
        getElement(`open-${dialog}`).addEventListener('click', () => { void app.exchangeRates.open(dialog); });
    }

    // Map dialog
    const mapDialog = document.querySelector<HTMLDialogElement>(SELECTORS.MAP_DIALOG);
    if (mapDialog) {
        // Escape and the backdrop end the modal map's history entry, like its ✕
        setupDialogBackdropClose(mapDialog, () => { app.shopMapDialog.closeModal(); });
    }

    // Cart dialog (opened from the cart button and the map, see openCartDialog)
    setupDialogBackdropClose(getElement<HTMLDialogElement>(DIALOG_IDS.CART));
}
