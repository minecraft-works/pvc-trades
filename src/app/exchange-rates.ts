/**
 * Exchange rates and Opportunities dialogs, loaded on demand (ADR-021): they are
 * opened rarely and are not needed for the first render.
 *
 * @module app/exchange-rates
 */

import { toastLoadFailure } from '../rendering/toast.js';
import type { App, ExchangeRates } from './app.js';
import { loadOnce } from './load-once.js';

/**
 * Create the opener of the exchange rates and opportunities dialogs, which share one chunk
 * @param app - The app's handlers
 * @returns Loader and opener of the dialogs; a failed load is told and tried again on the next open
 */
export function createExchangeRates(app: App): ExchangeRates {
    const load = loadOnce(() => import('./exchange-rates-dialog.js'));
    return {
        load,
        open: (dialog, tab) => load().then(({ openExchangeDialog }) => { openExchangeDialog(app, dialog, tab); }).catch(toastLoadFailure(`the ${dialog === 'rates' ? 'exchange rates' : 'opportunities'}`)),
    };
}
