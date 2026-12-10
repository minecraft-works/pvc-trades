/**
 * Exchange rates and Flips dialogs, loaded on demand (ADR-021): they are
 * opened rarely and are not needed for the first render.
 *
 * @module app/exchange-rates
 */

import type { App, ExchangeRates } from './app.js';
import { loadOnce } from './load-once.js';

/**
 * Create the opener of the exchange rates and flips dialogs, which share one chunk
 * @param app - The app's handlers
 * @returns Loader and opener of the dialogs
 */
export function createExchangeRates(app: App): ExchangeRates {
    const load = loadOnce(() => import('./exchange-rates-dialog.js'));
    return {
        load,
        open: async (dialog) => {
            const { openExchangeDialog } = await load();
            openExchangeDialog(app, dialog);
        },
    };
}
