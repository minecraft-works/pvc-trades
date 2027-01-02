/**
 * The watchlist and the shop map dialog (loaded on demand, ADR-021), and the
 * header buttons that open the dialogs.
 *
 * @module app/dialogs-setup
 */

import { type BookmarksUIHandler, createBookmarksUIHandler } from '../bookmarks/bookmarks-ui-view.js';
import { DIALOG_IDS, SELECTORS } from '../constants/selectors.js';
import { giveWay } from '../dialogs/dialog-utilities.js';
import { setupDialogBackdropClose } from '../dialogs/index.js';
import type { FavoritesUIHandler } from '../favorites/index.js';
import { createFavoritesUIHandler } from '../favorites/index.js';
import type { MapFocusTarget } from '../map/shop-map-bookmarks-view.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { favoritesStore, getConfig } from '../stores/index.js';
import type { App, ShopMap } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { getElement } from './dom.js';
import { loadOnceKeeping } from './load-once.js';

/**
 * Load personal bookmarks and create their UI
 * @param app - The app's handlers
 * @returns The bookmarks UI handler
 */
export function createBookmarks(app: App): BookmarksUIHandler {
    const bookmarksUI = createBookmarksUIHandler({
        showOnMap: (bookmark) => { app.shopMapDialog.openBookmark(bookmark); },
    });
    bookmarksUI.setup();
    return bookmarksUI;
}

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
    const closeModal = (): void => { app.views.back(); };
    const handler = loadOnceKeeping(async () => {
        const { createShopMapDialogHandler, resultsMapDependencies, summarizeOwner, summarizeShopAt } = await import('./maps-lazy.js');
        return createShopMapDialogHandler({
            onCloseFromCart: () => { openCartDialog(app, false); },
            isOpenedFromCart: () => app.mapOpenedFromCart,
            clearOpenedFromCart: () => { app.mapOpenedFromCart = false; },
            getConfig: () => getConfig(),
            getShopSummary: (x, y, z, world) => summarizeShopAt(app.dataLoader.getAllTrades(), { x, y, z, world }),
            getOwnerSummary: (player) => summarizeOwner(app.dataLoader.getAllTrades(), player),
            // The shop's trades show in the trade table, whichever view the map was in (one history entry)
            showShopTrades: (filter) => { app.quickSearch.showShopTrades(filter); },
            ...resultsMapDependencies(app),

            step: (shown) => { app.views.step(shown); },
            note: (shown) => { app.views.note(shown); },
            closeModal,
            onAddBookmark: (draft) => { app.bookmarksUI.open(draft); },
            onEditBookmark: (bookmark) => { app.bookmarksUI.edit(bookmark.id); },
            onDisableBookmark: (bookmark) => {
                void import('../stores/bookmarks-store.js').then(({ bookmarksStore }) => {
                    bookmarksStore.update(bookmark.id, { disabled: true });
                });
            },
        });
    });
    const openInMap = (target: MapFocusTarget, returnToBookmarkId?: string): void => {
        let returnTo: { readonly dialogId: string; readonly bookmarkId?: string | undefined } | undefined;
        if (app.mapOpenedFromCart) {
            app.mapOpenedFromCart = false;
            returnTo = { dialogId: DIALOG_IDS.CART };
        } else if (returnToBookmarkId === undefined) {
            const openModal = document.querySelector<HTMLDialogElement>('dialog[open]:modal');
            if (openModal && openModal.id !== '') {
                giveWay(openModal);
                returnTo = { dialogId: openModal.id };
            }
        } else {
            const bmDialog = document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.BOOKMARKS}`);
            if (bmDialog?.open === true) { giveWay(bmDialog); }
            returnTo = { dialogId: DIALOG_IDS.BOOKMARKS, bookmarkId: returnToBookmarkId };
        }
        void import('./map-view-setup.js').then(({ openInMapView }) => { openInMapView(app, target, returnTo); });
    };
    const failed = toastLoadFailure('the map');
    /** The history entry (`history.state`) whose map couldn't load, once told */
    let toldOn: unknown;
    return {
        load: handler.load,
        openShop: (x, y, z, world) => { openInMap({ kind: 'shop', shop: { x, y, z, world } }); },
        openBookmark: (bookmark) => { openInMap({ kind: 'bookmark', bookmark }, bookmark.id); },
        openPlaces: (places, draw) => {
            const [only] = places;
            if (only && places.length === 1 && !draw && only.tradeKey !== undefined) {
                openInMap({ kind: 'shop', shop: only });
                return;
            }
            openInMap({ kind: 'places', places, draw });
        },
        showResultsView: (request) => {
            handler.use((shopMap) => { shopMap.showResultsView(request); }, (error) => {
                // Told once, for the entry it failed on, and only while the Map view shows: another draw waiting for the
                // same code (a tab that comes on draws the view again) fails with it, and going back twice leaves the app
                if (app.views.current() !== 'map' || history.state === toldOn) { return; }
                toldOn = history.state;
                failed(error);
                app.views.fallBack('map');
            });
        },
        restoreResultsView: (entry) => { handler.loaded()?.restoreResultsView(entry); },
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
