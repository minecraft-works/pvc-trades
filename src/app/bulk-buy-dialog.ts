/**
 * The bulk buy planner's dialog with its wiring (ADR-041), loaded on demand
 * (ADR-021) by app/bulk-buy.ts: only the row menu's "Buy in bulk…" needs it.
 *
 * @module app/bulk-buy-dialog
 */

import { type BulkDialog, createBulkDialog } from '../bulk/bulk-dialog.js';
import { createCurrencyTest } from '../bulk/bulk-rates.js';
import { getCoreCurrencies } from '../valuation/currency-graph.js';
import type { App } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { switchTab } from './cart-tabs.js';
import { whenHiddenShopsKnown } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/**
 * Create the dialog, once the hidden shops are known
 * @param app - The app's handlers
 * @returns The dialog's opener
 */
export async function createAppBulkDialog(app: App): Promise<BulkDialog> {
    // Hidden shops are read at startup when there are any: plans must not use them meanwhile
    const isHidden = await whenHiddenShopsKnown();
    return createBulkDialog({
        isHidden,
        getTrades: () => app.dataLoader.getAllTrades(),
        getRates: () => getRestoredValuation(app.dataLoader.getPriceTables()),
        // The core currencies are read with the first shop data, before any row menu opens
        isCurrency: createCurrencyTest(getCoreCurrencies()),
        showRoute: () => {
            openCartDialog(app, false);
            switchTab(app, 'navigate');
        },
        // The map opens over the dialog, which is still there when it closes
        openShop: (trade) => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); },
    });
}
