/**
 * Exchange rates dialog and flip finder, loaded on demand (ADR-021): the
 * dialog is opened rarely and is not needed for the first render.
 *
 * @module app/exchange-rates
 */

import type { App, ExchangeRates } from './app.js';
import { loadOnce } from './load-once.js';

/**
 * Create the exchange rates dialog opener
 * @param app - The app's handlers
 * @returns Loader and opener of the dialog
 */
export function createExchangeRates(app: App): ExchangeRates {
    const load = loadOnce(() => import('./exchange-rates-dialog.js'));
    return {
        load,
        open: async (tab) => {
            const { openExchangeRates } = await load();
            openExchangeRates(app, tab);
        },
    };
}
