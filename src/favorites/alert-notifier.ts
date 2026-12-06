/**
 * Delivers watchlist price drop alerts (ADR-030, ADR-035): after each data
 * change, finds the cheapest offer of each watched item per currency and
 * announces the ones that dropped in a toast, and in a system notification
 * while the tab is in the background (if turned on). Its own chunk, loaded by
 * alert-trigger.ts once an item has alerts on (ADR-021).
 *
 * @module favorites/alert-notifier
 */

import { whenHiddenShopsKnown } from '../app/hidden-shops-setup.js';
import { ALERTS } from '../constants.js';
// Already on demand here, so the toast view directly: showToast (toast.ts) would pull its code into the initial bundle
import { showToastNow } from '../rendering/toast-view.js';
import { buildSearchHref } from '../search/query.js';
import { alertPriceStore } from '../stores/alert-price-store.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { Trade } from '../types.js';
import { getNotificationState, showSystemNotification } from './alert-notifications.js';
import { describeDrops, findCheapestOffers, isAlerting, type PriceDrop, readOpenSearchUrl, selectPriceDrops } from './price-alerts.js';

/** The shop data the alerts check, and the refresh they keep going while hidden (the data loader) */
export interface AlertDataSource {
    /** All trades */
    readonly getAllTrades: () => readonly Trade[];
    /** Shop data refresh while the page is hidden; undefined pauses it */
    readonly setHiddenRefreshMs: (ms: number | undefined) => void;
}

/** What the notifier needs */
export interface AlertNotifierDeps {
    readonly favoritesStore: FavoritesStore;
    readonly dataLoader: AlertDataSource;
    /** Open the watchlist */
    readonly openWatchlist: () => void;
}

/** Public API */
export interface AlertNotifier {
    /** Look for price drops and announce them; also starts or stops refreshing while hidden */
    readonly check: () => void;
}

/**
 * The page an alert shows: a search for the item (`?buy=elytra`), or the app for several items
 * @param drop - The only drop, if just one
 * @returns Absolute URL under the app's base path
 */
function alertUrl(drop: PriceDrop | undefined): string {
    const base = new URL(import.meta.env.BASE_URL, globalThis.location.origin).href;
    return drop ? buildSearchHref(base, drop.itemName.toLowerCase(), '') : base;
}

/**
 * Show an item's search: put its URL in the history (a new entry unless it is
 * the current page) and let the URL sync (quick-search/url-sync.ts) apply it,
 * as Back/Forward would
 * @param url - The search URL
 */
function showSearch(url: string): void {
    document.querySelector<HTMLDialogElement>('#favorites-dialog')?.close();
    if (url === globalThis.location.href) {
        history.replaceState(undefined, '', url);
    } else {
        history.pushState(undefined, '', url);
    }
    globalThis.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * Apply the search a notification click asks for: the PWA service worker
 * focuses this window and posts `{ type: 'open-search', url }`. Inert without
 * a service worker.
 */
function listenForNotificationClicks(): void {
    if (!('serviceWorker' in navigator)) { return; }
    const basePath = import.meta.env.BASE_URL;
    navigator.serviceWorker.addEventListener('message', (event) => {
        const url = readOpenSearchUrl(event.data, { origin: globalThis.location.origin, basePath });
        if (url) { showSearch(url); }
    });
}

/**
 * Refresh while hidden only while an item has alerts on and notifications work
 * @param dataLoader - The refresh to adjust
 * @param alerting - Whether an item has alerts on
 */
function syncHiddenRefresh(dataLoader: AlertDataSource, alerting: boolean): void {
    dataLoader.setHiddenRefreshMs(alerting && getNotificationState() === 'on' ? ALERTS.HIDDEN_REFRESH_MS : undefined);
}

/**
 * Create the notifier
 * @param deps - Store, shop data and the watchlist opener
 * @returns The notifier
 */
export function createAlertNotifier(deps: AlertNotifierDeps): AlertNotifier {
    listenForNotificationClicks();

    /**
     * Announce drops: always a toast, plus a system notification while hidden
     * @param drops - Drops (at least one)
     */
    function announce(drops: readonly PriceDrop[]): void {
        const text = describeDrops(drops);
        const only = drops.length === 1 ? drops[0] : undefined;
        const url = alertUrl(only);
        const show = (): void => {
            if (!only) {
                deps.openWatchlist();
                return;
            }
            showSearch(url);
        };
        const hidden = document.visibilityState === 'hidden';
        showToastNow({
            message: text.message,
            tone: 'alert',
            action: { label: 'Show', run: show },
            // Still there on return to the tab
            ...(hidden && { timeoutMs: 0 }),
        });
        if (hidden && getNotificationState() === 'on') {
            // Where the page cannot show notifications after all, stop refreshing while hidden
            void showSystemNotification({ url, title: text.title, body: text.body, onClick: show }).then(() => { syncHiddenRefresh(deps.dataLoader, true); });
        }
    }

    /**
     * Compare the cheapest offers with the reference prices and announce the drops
     * @param isHidden - Trades in hidden shops, left out
     */
    function checkOffers(isHidden: (trade: Trade) => boolean): void {
        const favorites = deps.favoritesStore.getAll();
        const trades = deps.dataLoader.getAllTrades();
        // Without data every pair would look gone
        if (!favorites.some(favorite => isAlerting(favorite)) || trades.length === 0) { return; }
        const offers = findCheapestOffers(trades, favorites, isHidden);
        const { drops, next } = selectPriceDrops(offers, alertPriceStore.load(), Date.now());
        alertPriceStore.save(next);
        if (drops.length > 0) { announce(drops); }
    }

    function check(): void {
        const alerting = deps.favoritesStore.getAll().some(favorite => isAlerting(favorite));
        syncHiddenRefresh(deps.dataLoader, alerting);
        if (!alerting) { return; }
        // A hidden shop's price must not alert, also before the hidden shops are read at startup
        whenHiddenShopsKnown().then(checkOffers).catch((error: unknown) => {
            console.warn('Failed to check price alerts:', error);
        });
    }

    return { check };
}
