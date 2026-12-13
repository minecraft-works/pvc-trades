/**
 * Delivers watchlist price drop alerts (ADR-030, ADR-035): after each data
 * change, finds the cheapest offer of each watched item per currency and
 * announces the ones that dropped in a toast with a sound, and in a system
 * notification (if turned on). Its own chunk, loaded by
 * alert-trigger.ts once an item has alerts on (ADR-021).
 *
 * @module favorites/alert-notifier
 */

import { whenHiddenShopsKnown } from '../app/hidden-shops-setup.js';
import { buildSearchHref } from '../search/query.js';
import { alertPriceStore } from '../stores/alert-price-store.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { Trade } from '../types.js';
import { deliverAlert } from './alert-delivery.js';
import { isFlipsAlertUrl } from './flip-alerts.js';
import { type HiddenRefreshTarget, syncHiddenRefresh } from './hidden-refresh.js';
import { describeDrops, findCheapestOffers, isAlerting, type PriceDrop, readOpenSearchUrl, selectPriceDrops } from './price-alerts.js';

/** The shop data the alerts check, and the refresh they keep going while hidden (the data loader) */
export interface AlertDataSource extends HiddenRefreshTarget {
    /** All trades */
    readonly getAllTrades: () => readonly Trade[];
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
 * a service worker. The flip alert's clicks are for its own listener.
 */
function listenForNotificationClicks(): void {
    if (!('serviceWorker' in navigator)) { return; }
    const basePath = import.meta.env.BASE_URL;
    navigator.serviceWorker.addEventListener('message', (event) => {
        const url = readOpenSearchUrl(event.data, { origin: globalThis.location.origin, basePath });
        if (url && !isFlipsAlertUrl(url)) { showSearch(url); }
    });
}

/**
 * Create the notifier
 * @param deps - Store, shop data and the watchlist opener
 * @returns The notifier
 */
export function createAlertNotifier(deps: AlertNotifierDeps): AlertNotifier {
    listenForNotificationClicks();

    /**
     * Announce drops: a toast, a sound and, with notifications on, a system notification
     * @param drops - Drops (at least one)
     */
    function announce(drops: readonly PriceDrop[]): void {
        const only = drops.length === 1 ? drops[0] : undefined;
        const url = alertUrl(only);
        deliverAlert({
            url,
            text: describeDrops(drops),
            show: () => {
                if (only) {
                    showSearch(url);
                } else {
                    deps.openWatchlist();
                }
            },
            // Where the page cannot show notifications after all, stop refreshing while hidden
            onSystemNotification: () => { syncHiddenRefresh(deps.dataLoader, true); },
        });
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
        const offers = findCheapestOffers(trades, favorites, blockConversionsStore.get(), isHidden);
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
