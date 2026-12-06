/**
 * The bulk buy planner (ADR-041), loaded on demand (ADR-021): opened from a
 * trade row's menu, rarely, and never needed for the first render. Its
 * wiring is in app/bulk-buy-dialog.ts, loaded with the dialog.
 *
 * @module app/bulk-buy
 */

import { toastLoadFailure } from '../rendering/toast.js';
import type { App, BulkBuy } from './app.js';
import { loadOnce } from './load-once.js';

/**
 * Create the bulk buy dialog's opener
 * @param app - The app's handlers
 * @returns The opener; a failed load is retried on the next call
 */
export function createBulkBuy(app: App): BulkBuy {
    const load = loadOnce(async () => {
        const { createAppBulkDialog } = await import('./bulk-buy-dialog.js');
        return createAppBulkDialog(app);
    });
    return {
        open: (item) => {
            load().then((dialog) => { dialog.open(item); }).catch(toastLoadFailure('the bulk buy planner'));
        },
    };
}
