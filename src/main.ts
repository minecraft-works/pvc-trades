/**
 * Main application entry point for Shop Trade Viewer
 *
 * The composition root: creates the handlers in order and then wires the
 * DOM. Handlers reach each other lazily through the {@link App} object; each
 * feature's wiring lives in `src/app/`:
 * - `app/search-setup.ts`       — search/sort handler, renderer, search fields
 * - `app/quick-search-setup.ts` — field menus, scope pills, URL sync
 * - `app/views-setup.ts`        — the view tabs under the search (ADR-058); `app/map-view-setup.ts` the Map view
 * - `app/keyboard.ts`           — global keyboard shortcuts
 * - `app/trade-rows.ts`         — clicks and keys on trade rows
 * - `app/cart-setup.ts`, `app/cart-tabs.ts` — cart dialog and its tabs
 * - `app/navigation-setup.ts`   — live navigation (loaded on demand)
 * - `app/dialogs-setup.ts`      — watchlist, shop map (loaded on demand), header dialogs
 * - `app/exchange-rates.ts`     — exchange rates dialog (loaded on demand)
 * - `app/bulk-trade.ts`        — bulk buy and sell planner (loaded on demand)
 * - `app/trade-details-loader.ts` — trade details dialog (loaded on demand)
 * - `app/help-setup.ts`         — help dialog (loaded on demand)
 * - `app/history-updates.ts`   — trend arrows and new trades from the history Worker (fetched on demand)
 * - `app/sync-setup.ts`         — device sync (loaded on demand, ADR-045)
 * - `app/pwa-setup.ts`          — service worker registration (production builds)
 *
 * @module main
 */

import type { App } from './app/app.js';
import { createBulkTrade } from './app/bulk-trade.js';
import { createCart, prefetchCartExtras, setupCartDialog } from './app/cart-setup.js';
import { setupCartTabs, setupPlayerNameInput } from './app/cart-tabs.js';
import { createBookmarks, createFavorites, createShopMap, setupDialogs } from './app/dialogs-setup.js';
import { createExchangeRates } from './app/exchange-rates.js';
import { loadHeaderMenu, setupHeaderMenus } from './app/header-menu-setup.js';
import { setupHelp } from './app/help-setup.js';
import { createHistoryUpdates } from './app/history-updates.js';
import { setupKeyboardShortcuts } from './app/keyboard.js';
import { createNavigation } from './app/navigation-setup.js';
import { setupPwa } from './app/pwa-setup.js';
import { createQuickSearch } from './app/quick-search-setup.js';
import { createRenderer, createSearch, setupSearchInputs } from './app/search-setup.js';
import { setupShare } from './app/share-setup.js';
import { setupSync, startSync } from './app/sync-setup.js';
import { setupTelemetry } from './app/telemetry-setup.js';
import { createTradeDetailsLoader } from './app/trade-details-loader.js';
import { setupTradeRows } from './app/trade-rows.js';
import { createViews } from './app/views-setup.js';
import { refreshCartButtonStates, updateCartBadge } from './cart/index.js';
import { QUICK_SEARCH } from './constants/thresholds.js';
import { createDataLoaderHandler } from './data-loader/index.js';
import { debugNavigation } from './debug.js';
import { prefetchLeaflet } from './map/leaflet.js';
import { hydrateIcons } from './rendering/icons.js';
import { showToast } from './rendering/toast.js';
import { loadTradeContextMenu } from './rendering/trade-context-menu.js';
import { cartStore, navigationStore } from './stores/index.js';
import { removeObsoleteStorage } from './stores/obsolete-storage.js';
import { routeProgressStore } from './stores/route-progress-store.js';

// Collect errors from the very start; reporting starts after the first data load
const telemetry = setupTelemetry();

// Global error boundary — routes uncaught async errors to debug logger
globalThis.addEventListener('unhandledrejection', (event) => {
    debugNavigation('Unhandled promise rejection: %O', event.reason);
});

// E2E tests show toasts directly (dev server and `--mode e2e` builds only, not production)
if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
    globalThis.__showToast = showToast;
}

/**
 * Work for after the first data load: prefetch what is likely needed next
 * @param app - The app's handlers
 */
function prefetchAfterLoad(app: App): void {
    prefetchLeaflet();
    // One chunk holds both maps; a failed prefetch is retried when a map opens or the Route tab shows
    app.shopMapDialog.load().catch(() => { /* see above */ });
    app.navigation.load().catch(() => { /* see above */ });
    // Biomes are rarely the first thing picked, so their rules can wait for an idle moment
    const loadBiomes = (): void => { app.quickSearch.loadBiomes(); };
    if ('requestIdleCallback' in globalThis) {
        requestIdleCallback(loadBiomes, { timeout: QUICK_SEARCH.BIOME_PREFETCH_TIMEOUT_MS });
    } else {
        setTimeout(loadBiomes, QUICK_SEARCH.BIOME_PREFETCH_TIMEOUT_MS);
    }
    app.exchangeRates.load().catch(() => { /* retried, and reported, when Flips or the rates open */ });
    // A failed prefetch is retried, and reported, when the details are opened
    app.tradeDetails.load().catch(() => { /* see above */ });
    app.favoritesUI.loadDialog().catch(() => { /* retried when the watchlist opens */ });
    prefetchCartExtras();
    loadTradeContextMenu().catch(() => { /* retried when the menu opens */ });
    loadHeaderMenu().catch(() => { /* retried when the menu opens */ });
    // The Map view and its tab: a small chunk (the map's own code is maps-lazy, prefetched above)
    import('./app/map-view-setup.js').then((setup) => { setup.startMapView(app); }).catch(() => { /* the tab stays disabled */ });
    // The Collectables view and its tab: a small chunk that loads the view itself on demand
    import('./collectables/collectables-page-loader.js').then((loader) => { loader.startCollectables(app); }).catch(() => { /* the tab stays disabled */ });
    setupPwa();
    startSync(app);
}

document.addEventListener('DOMContentLoaded', () => {
    // The daily deals dashboard is gone: drop the snapshots it left in localStorage
    removeObsoleteStorage();
    hydrateIcons();

    // Handlers are created below in order; these getters are only called once they exist
    const app: App = {
        get dataLoader() { return dataLoader; },
        get search() { return search; },
        get quickSearch() { return quickSearch; },
        get renderer() { return renderer; },
        get bookmarksUI() { return bookmarksUI; },
        get favoritesUI() { return favoritesUI; },
        get shopMapDialog() { return shopMapDialog; },
        get exchangeRates() { return exchangeRates; },
        get bulk() { return bulk; },
        get tradeDetails() { return tradeDetails; },
        get cart() { return cart; },
        get navigation() { return navigation; },
        get views() { return views; },
        mapOpenedFromCart: false,
    };

    // Before anything reads the URL: a cart link is taken out of it so that no history entry keeps it
    setupShare(app);
    setupSync(app);
    // After them, so a cart link or pairing code in the address is gone before the views read it
    const views = createViews(app);

    // Initialize data loader (owns trade state, item values, deviation calculator)
    const dataLoader = createDataLoaderHandler({
        showMessage: (message) => { renderer.showMessage(message); },
        // After the first load and each refresh that brought new data: also the moment to check the price alerts
        // and to start the history updates (once; they follow the hourly snapshots)
        search: () => {
            search.search();
            favoritesUI.checkAlerts();
            startHistoryUpdates();
            app.onShopData?.();
            app.navigation.shopDataChanged();
        },
    });
    const quickSearch = createQuickSearch(app);
    const exchangeRates = createExchangeRates(app);
    const bulk = createBulkTrade(app);
    const tradeDetails = createTradeDetailsLoader(app);
    const startHistoryUpdates = createHistoryUpdates(app);
    void dataLoader.loadShops().then(() => {
        prefetchAfterLoad(app);
        telemetry.start();
    });

    // Register cart change listener before loading
    cartStore.onChange(updateCartBadge);
    cartStore.onChange(refreshCartButtonStates);
    cartStore.load();
    routeProgressStore.loadProgress();
    navigationStore.loadMode();
    navigationStore.loadView();

    // Search first: the modules below depend on it
    const search = createSearch(app);
    const bookmarksUI = createBookmarks(app);
    const favoritesUI = createFavorites(app);
    const shopMapDialog = createShopMap(app);
    const renderer = createRenderer(app);
    const cart = createCart();
    const navigation = createNavigation(app);

    quickSearch.setup();
    setupSearchInputs(app);
    setupKeyboardShortcuts();
    setupDialogs(app);
    setupCartDialog(app);
    setupHeaderMenus(app);
    setupHelp();
    setupCartTabs(app);
    setupPlayerNameInput();
    navigation.setupControls();
    setupTradeRows(app);
});
