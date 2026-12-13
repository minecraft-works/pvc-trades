/**
 * The bulk dialog with its wiring (ADR-041), loaded on demand (ADR-021) by
 * app/bulk-trade.ts: only the bulk buttons of the search fields need it.
 * On a click it finds the items the field's results show (after all
 * scopes, exclusions and hidden shops), so typing costs nothing.
 *
 * @module app/bulk-trade-dialog
 */

import { createBulkDialog } from '../bulk/bulk-dialog.js';
import { createCurrencyTest } from '../bulk/bulk-rates.js';
import { findBulkVariants } from '../bulk/bulk-variants.js';
import { showToast } from '../rendering/toast.js';
import type { SearchSide } from '../search/scope.js';
import { getValuationSettings } from '../stores/valuation-settings.js';
import { getCoreCurrencies } from '../valuation/currency-graph.js';
import type { App } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { switchTab } from './cart-tabs.js';
import { getElement, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { whenHiddenShopsKnown } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/** Opens the bulk dialog on a search field's results */
export interface AppBulkDialog {
    /** Buy (Buying field) or sell (Paying field) an item the field's results show */
    readonly openFromSearch: (side: SearchSide) => void;
}

/**
 * Create the dialog, once the hidden shops are known
 * @param app - The app's handlers
 * @returns The dialog's opener
 */
export async function createAppBulkDialog(app: App): Promise<AppBulkDialog> {
    // Hidden shops are read at startup when there are any: plans must not use them meanwhile
    const isHidden = await whenHiddenShopsKnown();
    const dialog = createBulkDialog({
        isHidden,
        getTrades: () => app.dataLoader.getAllTrades(),
        getRates: () => getRestoredValuation(app.dataLoader.getPriceTables()),
        // The core currencies are read with the first shop data, before a field has results
        isCurrency: createCurrencyTest(getCoreCurrencies(getValuationSettings()), getValuationSettings().blockConversions),
        coreCurrencies: getCoreCurrencies(getValuationSettings()),
        showRoute: () => {
            openCartDialog(app, false);
            switchTab(app, 'navigate');
        },
        // The map opens over the dialog, which is still there when it closes
        openShop: (trade) => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); },
    });
    return {
        openFromSearch: (side) => {
            const query = getElement<HTMLInputElement>(side === 'buy' ? SEARCH_WANT_ID : SEARCH_GIVE_ID).value;
            const variants = findBulkVariants(app.renderer.getResults(), side, query, getValuationSettings().blockConversions);
            if (variants.length === 0) {
                showToast({ message: 'No single item to plan in these results' });
                return;
            }
            dialog.open({ mode: side === 'buy' ? 'buy' : 'sell', variants });
        },
    };
}
