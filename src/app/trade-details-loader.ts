/**
 * The trade details dialog, loaded on first use or when the browser is idle
 * after the first data load (ADR-021).
 *
 * @module app/trade-details-loader
 */

import type { App, TradeDetails } from './app.js';
import { loadOnce } from './load-once.js';

const LOAD_FAILED_MESSAGE = "Couldn't load the item details. Check your connection and try again.";

/**
 * Tell the user the details could not be shown: visibly in the status line
 * under the search (the next data refresh replaces it) and to screen readers
 * through an alert
 */
function showLoadFailure(): void {
    const freshness = document.querySelector('#data-freshness');
    if (freshness) {
        freshness.textContent = LOAD_FAILED_MESSAGE;
        freshness.classList.add('stale');
    }
    let alert = document.querySelector('#trade-details-alert');
    if (!alert) {
        alert = document.createElement('p');
        alert.id = 'trade-details-alert';
        alert.className = 'visually-hidden';
        alert.setAttribute('role', 'alert');
        document.body.append(alert);
    }
    alert.textContent = LOAD_FAILED_MESSAGE;
}

/**
 * Create the loader and opener of the trade details dialog
 * @param app - The app's handlers
 * @returns Prefetch and open functions; a failed load is retried on the next call
 */
export function createTradeDetailsLoader(app: App): TradeDetails {
    const load = loadOnce(async () => {
        const { createTradeDetailsHandler } = await import('../dialogs/trade-details.js');
        return createTradeDetailsHandler({ getTrade: (key) => app.dataLoader.getTradeByKey(key) });
    });

    return {
        load,
        open: (row, isResult) => {
            load().then((open) => { open(row, isResult); }).catch((error: unknown) => {
                console.warn('Failed to show the trade details:', error);
                showLoadFailure();
            });
        },
    };
}
