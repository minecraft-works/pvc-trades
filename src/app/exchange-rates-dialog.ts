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
import type { FlipAlertContext } from '../favorites/flip-alerts.js';
import { isFlipAlertOn } from '../stores/flip-alert-store.js';
import { cartStore } from '../stores/index.js';
import type { Flip } from '../valuation/flips.js';
import type { Valuation } from '../valuation/valuation-model.js';
import type { App, ExchangeDialog } from './app.js';
import { getElement } from './dom.js';
import { setFlipAlert, syncFlipAlertRefresh } from './flip-alert-notifier.js';
import { getFlips } from './flips-data.js';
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
    const alertContext: FlipAlertContext = { dataLoader: app.dataLoader, openFlips: () => { void app.exchangeRates.open('flips'); } };
    openDialog(DIALOG_IDS.FLIPS, () => {
        renderFlipsDialog(getElement<HTMLDialogElement>(DIALOG_IDS.FLIPS), {
            getFlips: () => getFlips(app.dataLoader),
            addToCart: addFlipToCart,
            isInCart: flip => cartStore.has(flip.buy.trade) && cartStore.has(flip.sell.trade),
            openShop: trade => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); },
            alert: {
                isOn: isFlipAlertOn,
                setOn: (on) => { setFlipAlert(alertContext, on); },
                onNotificationsEnabled: () => { syncFlipAlertRefresh(alertContext); },
            },
        });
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