/**
 * Exchange rates dialog and flip finder, loaded on demand (ADR-021).
 *
 * @module app/exchange-rates
 */

import { refreshCartButtonStates } from '../cart/index.js';
import { DIALOG_IDS } from '../constants.js';
import { openDialog } from '../dialogs/index.js';
import type * as MatrixDialogModule from '../dialogs/matrix-dialog.js';
import { cartStore } from '../stores/index.js';
import type * as FlipsModule from '../valuation/flips.js';
import type { Flip } from '../valuation/flips.js';
import type { App, ExchangeRates } from './app.js';
import { getElement } from './dom.js';

/**
 * Create the exchange rates dialog opener
 * @param app - The app's handlers
 * @returns Loader and opener of the dialog
 */
export function createExchangeRates(app: App): ExchangeRates {
    type ExchangeRatesModules = readonly [typeof MatrixDialogModule, typeof FlipsModule];
    let exchangeRatesLoading: Promise<ExchangeRatesModules> | undefined;

    /**
     * Load the exchange rates dialog and flip finder (once). They are a separate
     * chunk: the dialog is opened rarely and is not needed for the first render.
     * @returns The dialog and flips modules
     */
    function loadExchangeRates(): Promise<ExchangeRatesModules> {
        exchangeRatesLoading ??= Promise.all([
            import('../dialogs/matrix-dialog.js'),
            import('../valuation/flips.js'),
        ] as const).catch((error: unknown) => {
            exchangeRatesLoading = undefined;
            throw error;
        });
        return exchangeRatesLoading;
    }

    /**
     * Open the exchange rates dialog, loading its code first if needed
     */
    async function openMatrixDialog(): Promise<void> {
        const [{ renderExchangeMatrix }, { findFlips }] = await loadExchangeRates();
        openDialog(DIALOG_IDS.MATRIX, () => {
            renderExchangeMatrix(getElement('matrix-container'), app.dataLoader.getValuation()?.currencies, getElement, {
                getFlips: () => getFlips(findFlips),
                addToCart: addFlipToCart,
                isInCart: flip => cartStore.has(flip.buy.trade) && cartStore.has(flip.sell.trade),
                openShop: trade => { app.shopMapDialog.open(trade.x, trade.y, trade.z, trade.world); },
            });
        });
    }

    /**
     * Profitable round trips between shops, ranked by emerald value of the profit
     * @param findFlips - Flip finder from the lazily loaded flips module
     * @returns Flips, best first
     */
    function getFlips(findFlips: typeof FlipsModule.findFlips): readonly Flip[] {
        const valuation = app.dataLoader.getValuation();
        const currencies = new Set(valuation?.currencies.currencies.map(name => name.toLowerCase()));
        return findFlips(app.dataLoader.getAllTrades(), {
            getValue: valuation ? (name: string) => valuation.getValue(name) : undefined,
            isCurrency: name => currencies.has(name.toLowerCase()),
        });
    }

    return { load: loadExchangeRates, open: openMatrixDialog };
}

/**
 * Put both legs of a flip in the cart, using each trade as often as one trip needs
 * @param flip - Flip to add
 */
function addFlipToCart(flip: Flip): void {
    for (const leg of [flip.buy, flip.sell]) {
        if (!cartStore.has(leg.trade)) { cartStore.add(leg.trade); }
        cartStore.setQuantity(leg.trade, leg.uses);
    }
    refreshCartButtonStates();
}
