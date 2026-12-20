/**
 * Exchange rates dialog and the Opportunities dialog: bargains (ADR-059),
 * round trips and trade chains (ADR-047) on its tabs. Loaded on demand
 * (ADR-021) through app/exchange-rates.ts, together with the rates, bargains,
 * flips and chains modules.
 *
 * @module app/exchange-rates-dialog
 */

import { refreshCartButtonStates } from '../cart/index.js';
import { appendToRouteOrder } from '../cart/route-order.js';
import { DIALOG_IDS } from '../constants/selectors.js';
import { openDialog } from '../dialogs/index.js';
import { type OpportunityTab, renderOpportunitiesDialog, renderRatesDialog } from '../dialogs/rates-flips-dialogs.js';
import type { FlipAlertContext } from '../favorites/flip-alerts.js';
import { isFlipAlertOn } from '../stores/flip-alert-store.js';
import { cartStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { Flip } from '../valuation/flips.js';
import type { Valuation } from '../valuation/valuation-model.js';
import type { App, ExchangeDialog } from './app.js';
import { getBargains } from './bargains-data.js';
import { getChainSearch } from './chains-data.js';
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
 * Open the Exchange rates or the Opportunities dialog
 * @param app - The app's handlers
 * @param dialog - Which one
 * @param tab - The Opportunities dialog's tab to show (default Bargains)
 */
export function openExchangeDialog(app: App, dialog: ExchangeDialog, tab?: OpportunityTab): void {
    if (dialog === 'rates') {
        openDialog(DIALOG_IDS.RATES, () => {
            renderRatesDialog(getElement<HTMLDialogElement>(DIALOG_IDS.RATES), getValuation(app)?.currencies);
        });
        return;
    }
    const alertContext: FlipAlertContext = { dataLoader: app.dataLoader, openFlips: () => { void app.exchangeRates.open('flips', 'flips'); } };
    const openShop = (trade: Trade): void => { app.shopMapDialog.openShop(trade.x, trade.y, trade.z, trade.world); };
    openDialog(DIALOG_IDS.FLIPS, () => {
        renderOpportunitiesDialog(getElement<HTMLDialogElement>(DIALOG_IDS.FLIPS), {
            tab,
            openShop,
            getFlips: () => getFlips(app.dataLoader),
            addToCart: addFlipToCart,
            isInCart: flip => cartStore.has(flip.buy.trade) && cartStore.has(flip.sell.trade),
            alert: {
                isOn: isFlipAlertOn,
                setOn: (on) => { setFlipAlert(alertContext, on); },
                onNotificationsEnabled: () => { syncFlipAlertRefresh(alertContext); },
            },
            bargains: {
                openShop,
                getBargains: () => getBargains(app.dataLoader),
                addToCart: (trade) => {
                    if (!cartStore.has(trade)) { cartStore.add(trade); }
                    refreshCartButtonStates();
                },
                isInCart: trade => cartStore.has(trade),
            },
            chains: {
                openShop,
                getSearch: () => getChainSearch(app.dataLoader),
                addToCart: chain => { addLegsToCart(chain.legs); },
                isInCart: chain => chain.legs.every(leg => cartStore.has(leg.trade)),
            },
        });
    });
}

/**
 * Put trades in the cart, each used as often as its leg says, and visit them
 * in this order, after any order already set
 * @param legs - Trades and their uses, in visiting order
 */
function addLegsToCart(legs: readonly { readonly trade: Trade; readonly uses: number }[]): void {
    for (const leg of legs) {
        if (!cartStore.has(leg.trade)) { cartStore.add(leg.trade); }
        cartStore.setQuantity(leg.trade, leg.uses);
    }
    cartStore.replaceAll(appendToRouteOrder(cartStore.items, legs.map(leg => getTradeKey(leg.trade))));
    refreshCartButtonStates();
}

/**
 * Put both legs of a flip in the cart, using each trade as often as one trip
 * needs, the buy before the sell in the route
 * @param flip - Flip to add
 */
function addFlipToCart(flip: Flip): void {
    addLegsToCart([flip.buy, flip.sell]);
}