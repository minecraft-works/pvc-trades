/**
 * Starts the watchlist price alerts (ADR-030): loads the notifier (its own
 * chunk, ADR-021) once an item has alerts on, and checks after every
 * watchlist change and, through the watchlist UI, every shop data change.
 *
 * @module favorites/alert-trigger
 */

import { loadOnce } from '../app/load-once.js';
import type { AlertNotifierDeps } from './alert-notifier.js';
import { isAlerting } from './price-alerts.js';

/** Public API */
export interface AlertTrigger {
    /** Look for new matches (loads the notifier first, if an item has alerts on) */
    readonly check: () => void;
}

/**
 * Create the trigger and check on every watchlist change
 * @param deps - What the notifier needs
 * @returns The trigger
 */
export function createAlertTrigger(deps: AlertNotifierDeps): AlertTrigger {
    let loaded = false;
    const load = loadOnce(async () => {
        const { createAlertNotifier } = await import('./alert-notifier.js');
        loaded = true;
        return createAlertNotifier(deps);
    });

    function check(): void {
        // Once loaded it also stops the hidden refresh when the last alert is turned off
        if (!loaded && !deps.favoritesStore.getAll().some(favorite => isAlerting(favorite))) { return; }
        load().then(notifier => { notifier.check(); }).catch((error: unknown) => {
            console.warn('Failed to check price alerts:', error);
        });
    }

    deps.favoritesStore.onChange(check);
    return { check };
}
