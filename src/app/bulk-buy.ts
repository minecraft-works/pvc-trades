/**
 * The bulk buy planner (ADR-041), loaded on demand (ADR-021): opened from a
 * trade row's menu, rarely, and never needed for the first render.
 *
 * @module app/bulk-buy
 */

import { showToast } from '../rendering/toast.js';
import type { App, BulkBuy } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { switchTab } from './cart-tabs.js';
import { whenHiddenShopsKnown } from './hidden-shops-setup.js';
import { loadOnce } from './load-once.js';

/**
 * Create the bulk buy dialog's loader and opener
 * @param app - The app's handlers
 * @returns Loader and opener; a failed load is retried on the next call
 */
export function createBulkBuy(app: App): BulkBuy {
    const load = loadOnce(async () => {
        // Hidden shops are read at startup when there are any: plans must not use them meanwhile
        const [{ createBulkDialog }, { getRestoredValuation }, isHidden] = await Promise.all([
            import('../bulk/bulk-dialog.js'),
            import('./restored-valuation.js'),
            whenHiddenShopsKnown(),
        ]);
        return createBulkDialog({
            isHidden,
            getTrades: () => app.dataLoader.getAllTrades(),
            getRates: () => getRestoredValuation(app.dataLoader.getPriceTables()),
            showRoute: () => {
                openCartDialog(app, false);
                switchTab(app, 'navigate');
            },
        });
    });
    return {
        load,
        open: (item) => {
            load().then((dialog) => { dialog.open(item); }).catch((error: unknown) => {
                console.warn('Failed to open the bulk buy planner:', error);
                showToast({ message: "Couldn't load the bulk buy planner. Check your connection and try again.", tone: 'alert' });
            });
        },
    };
}
