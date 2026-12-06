/**
 * Exchange rates dialog and the flip finder's dialog. Loaded on demand
 * (ADR-021) through app/exchange-rates.ts, together with the rates and flips
 * modules.
 *
 * @module app/exchange-rates-dialog
 */

import { refreshCartButtonStates } from '../cart/index.js';
import { DIALOG_IDS } from '../constants.js';
import { openDialog } from '../dialogs/index.js';
import { renderFlipsDialog, renderRatesDialog } from '../dialogs/rates-flips-dialogs.js';
import { cartStore } from '../stores/index.js';
import { findFlips,type Flip } from '../valuation/flips.js';
import type { Valuation } from '../valuation/valuation-model.js';
import type { App, ExchangeDialog } from './app.js';
import { getElement } from './dom.js';
import { isHiddenTrade } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

/**
 * The valuation of the current shop data (app/restored-valuation.ts): the
 * dialog needs the exchange rates
 * @param app - The app's handlers
 * @returns The valuation, or undefined before the first load
 */
function getValuation(app: App): Valuation | undefined {
    return getRestoredValuation(app.dataLoader.getPriceTables());
}

/**
 * Open the Exchange rates or the Flips dialog
 * @param app - The app's handlers
 * @param dialog - Which one
 */
export function openExchangeDialog(app: App, dialog: ExchangeDialog): void {
    if (dialog === 'rates') {
        openDialog(DIALOG_IDS.RATES, () => {
            renderRatesDialog(getElement<HTMLDialogElement>(DIALOG_IDS.RATES), getValuation(app)?.currencies);
        });
        return;
    }
    openDialog(DIALOG_IDS.FLIPS, () => {
        renderFlipsDialog(getElement<HTMLDialogElement>(DIALOG_IDS.FLIPS), {
            getFlips: () => getFlips(app),
            addToCart: addFlipToCart,
            isInCart: flip => cartStore.has(flip.buy.trade) && cartStore.has(flip.sell.trade),
            openShop: trade => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); },
        });
    });
}

/**
 * Profitable round trips between shops, ranked by emerald value of the profit
 * @param app - The app's handlers
 * @returns Flips, best first
 */
function getFlips(app: App): readonly Flip[] {
    const valuation = getValuation(app);
    const currencies = new Set(valuation?.currencies.currencies.map(name => name.toLowerCase()));
    return findFlips(app.dataLoader.getAllTrades(), {
        getValue: valuation ? (name: string) => valuation.getValue(name) : undefined,
        isCurrency: name => currencies.has(name.toLowerCase()),
        isHidden: isHiddenTrade,
    });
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
