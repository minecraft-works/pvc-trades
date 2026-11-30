/**
 * Delivers watchlist price alerts (ADR-030): after each data change, finds
 * the offers that match a watched item's target price or deal threshold and
 * announces the new ones in a toast, and in a system notification while the
 * tab is in the background (if turned on). Its own chunk, loaded by
 * alert-trigger.ts once an item has alerts on (ADR-021).
 *
 * @module favorites/alert-notifier
 */

import { ALERTS } from '../constants.js';
// Already on demand here, so the toast view directly: showToast (toast.ts) would pull its code into the initial bundle
import { showToastNow } from '../rendering/toast-view.js';
import { buildSearchHref } from '../search/query.js';
import { alertSeenStore } from '../stores/alert-seen-store.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { DeviationResult, Trade } from '../types.js';
import { getNotificationState, showSystemNotification } from './alert-notifications.js';
import { type AlertMatch, describeAlerts, findAlertMatches, isAlerting, readOpenSearchUrl, selectNewAlerts } from './price-alerts.js';

/** The shop data the alerts check, and the refresh they keep going while hidden (the data loader) */
export interface AlertDataSource {
    /** All trades */
    readonly getAllTrades: () => readonly Trade[];
    /** The current deviation calculator */
    readonly getDeviation: () => (trade: Readonly<Trade>) => Readonly<DeviationResult> | undefined;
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
    /** Look for new matches and announce them; also starts or stops refreshing while hidden */
    readonly check: () => void;
}

/**
 * The page an alert shows: a search for the item (`?buy=elytra`), or the app for several items
 * @param match - The only new match, if just one
 * @returns Absolute URL under the app's base path
 */
function alertUrl(match: AlertMatch | undefined): string {
    const base = new URL(import.meta.env.BASE_URL, globalThis.location.origin).href;
    return match ? buildSearchHref(base, match.itemName.toLowerCase(), '') : base;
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
     * Announce new matches: always a toast, plus a system notification while hidden
     * @param fresh - New matches (at least one)
     */
    function announce(fresh: readonly AlertMatch[]): void {
        const text = describeAlerts(fresh);
        const only = fresh.length === 1 ? fresh[0] : undefined;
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

    function check(): void {
        const favorites = deps.favoritesStore.getAll();
        const alerting = favorites.some(favorite => isAlerting(favorite));
        syncHiddenRefresh(deps.dataLoader, alerting);
        const trades = deps.dataLoader.getAllTrades();
        // Without data every offer would look gone (and be forgotten)
        if (!alerting || trades.length === 0) { return; }
        const matches = findAlertMatches({ trades, favorites, getDeviation: deps.dataLoader.getDeviation() });
        const { fresh, next } = selectNewAlerts(matches, alertSeenStore.load(), Date.now());
        alertSeenStore.save(next);
        if (fresh.length > 0) { announce(fresh); }
    }

    return { check };
}
