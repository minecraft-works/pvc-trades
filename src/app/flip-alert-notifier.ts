/**
 * Delivers the flip alert (ADR-044): after each data change, compares the best
 * flips with the ones at the last check and announces what entered or left
 * them (favorites/alert-delivery.ts: toast, sound, system notification). The
 * first check after the alert is turned on or the page loads only records the
 * best flips. Loaded on demand (ADR-021): by the Flips dialog, which
 * turns the alert on or off, and (through the watchlist's alert check) after
 * a data change while the alert is on.
 *
 * @module app/flip-alert-notifier
 */

import { deliverAlert } from '../favorites/alert-delivery.js';
import { describeTopFlipChange, diffTopFlips, type FlipAlertContext, flipsAlertUrl, isFlipsAlertUrl, selectTopFlips, type TopFlip, type TopFlipChange } from '../favorites/flip-alerts.js';
import { syncHiddenRefresh } from '../favorites/hidden-refresh.js';
import { isAlerting, readOpenSearchUrl } from '../favorites/price-alerts.js';
import { favoritesStore } from '../stores/favorites-store.js';
import { isFlipAlertOn, setFlipAlertOn } from '../stores/flip-alert-store.js';
import { getValuationSettings } from '../stores/valuation-settings.js';
import type { Trade } from '../types.js';
import { getFlips } from './flips-data.js';
import { whenHiddenShopsKnown } from './hidden-shops-setup.js';

/** Same tag on every flip notification, so a newer one replaces the previous one */
const NOTIFICATION_TAG = 'pvc-flip-alert';

/** The best flips at the last check; undefined until one was made while the alert is on */
let baseline: readonly TopFlip[] | undefined;
let listening = false;

/**
 * Show the Flips dialog when a notification is clicked: the PWA service worker
 * focuses this window and posts `{ type: 'open-search', url }`. Inert without
 * a service worker.
 * @param context - The app's data and Flips dialog
 */
function listenForNotificationClicks(context: FlipAlertContext): void {
    if (listening || !('serviceWorker' in navigator)) { return; }
    listening = true;
    const basePath = import.meta.env.BASE_URL;
    navigator.serviceWorker.addEventListener('message', (event) => {
        const url = readOpenSearchUrl(event.data, { origin: globalThis.location.origin, basePath });
        if (url && isFlipsAlertUrl(url)) { context.openFlips(); }
    });
}

/**
 * Refresh in the background only while an alert is on and notifications work
 * @param context - The app's data and Flips dialog
 */
export function syncFlipAlertRefresh(context: FlipAlertContext): void {
    syncHiddenRefresh(context.dataLoader, favoritesStore.getAll().some(favorite => isAlerting(favorite)));
}

/**
 * Announce a change: a toast, a sound and, with notifications on, a system notification
 * @param context - The app's data and Flips dialog
 * @param change - What entered and left the best flips (not both empty)
 */
function announce(context: FlipAlertContext, change: TopFlipChange): void {
    deliverAlert({
        text: describeTopFlipChange(change),
        url: flipsAlertUrl(new URL(import.meta.env.BASE_URL, globalThis.location.origin).href),
        tag: NOTIFICATION_TAG,
        show: context.openFlips,
        // Where the page cannot show notifications after all, stop refreshing while hidden
        onSystemNotification: () => { syncFlipAlertRefresh(context); },
    });
}

/**
 * Compare the best flips with the last check's and announce the difference
 * @param context - The app's data and Flips dialog
 * @param isHidden - Trades in hidden shops, left out
 */
function checkFlips(context: FlipAlertContext, isHidden: (trade: Readonly<Trade>) => boolean): void {
    // Without data every flip would look gone, and without prices the ranking is another one
    if (!isFlipAlertOn() || !context.dataLoader.getPriceTables() || context.dataLoader.getAllTrades().length === 0) { return; }
    const current = selectTopFlips(getFlips(context.dataLoader, isHidden), getValuationSettings().blockConversions);
    const previous = baseline;
    baseline = current;
    if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') { globalThis.__flipAlertChecks = (globalThis.__flipAlertChecks ?? 0) + 1; }
    if (!previous) { return; }
    const change = diffTopFlips(previous, current);
    if (change.added.length > 0 || change.removed.length > 0) { announce(context, change); }
}

/**
 * Check the flip alert after the shop data changed, or right after it was turned on
 * @param context - The app's data and Flips dialog
 */
export function checkFlipAlert(context: FlipAlertContext): void {
    if (!isFlipAlertOn()) { return; }
    listenForNotificationClicks(context);
    syncFlipAlertRefresh(context);
    // Data of the service worker's stored copy is old: its flips would differ from the fresh ones.
    // A hidden shop's flip must not count, also before the hidden shops are read at startup.
    Promise.all([context.dataLoader.whenFresh(), whenHiddenShopsKnown()])
        .then(([, isHidden]) => { checkFlips(context, isHidden); })
        .catch((error: unknown) => { console.warn('Failed to check the flip alert:', error); });
}

/**
 * Turn the flip alert on or off. Turning it on records the best flips now, so
 * only later changes alert.
 * @param context - The app's data and Flips dialog
 * @param on - Whether to alert
 */
export function setFlipAlert(context: FlipAlertContext, on: boolean): void {
    setFlipAlertOn(on);
    baseline = undefined;
    if (on) {
        checkFlipAlert(context);
    } else {
        syncFlipAlertRefresh(context);
    }
}
