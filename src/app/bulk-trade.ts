/**
 * The bulk planner (ADR-041), loaded on demand (ADR-021): opened from the
 * bulk button of the Buying field (buy in bulk) or the Paying field (sell
 * in bulk), rarely, and never needed for the first render. Its wiring, and
 * finding the items a field's results show, is in app/bulk-trade-dialog.ts,
 * loaded with the dialog.
 *
 * @module app/bulk-trade
 */

import { toastLoadFailure } from '../rendering/toast.js';
import type { App, BulkTrade } from './app.js';
import { loadOnce } from './load-once.js';

/**
 * Create the bulk dialog's opener
 * @param app - The app's handlers
 * @returns The opener; a failed load is retried on the next call
 */
export function createBulkTrade(app: App): BulkTrade {
    const load = loadOnce(async () => {
        const { createAppBulkDialog } = await import('./bulk-trade-dialog.js');
        return createAppBulkDialog(app);
    });
    return {
        openFromSearch: (side) => {
            load().then((dialog) => { dialog.openFromSearch(side); }).catch(toastLoadFailure('the bulk planner'));
        },
    };
}
