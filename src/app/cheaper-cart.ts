/**
 * The cheaper cart notice (ADR-041 section 6), wired when the cart dialog
 * first opens. Only cart-setup.ts imports this module, with `import()`, so
 * the comparison, the planner and the currency graph stay out of the initial
 * bundle (ADR-021). Once loaded, it compares again whenever the cart changes
 * or new shop data arrives while the cart dialog is open.
 *
 * @module app/cheaper-cart
 */

import { NO_RATES } from '../bulk/bulk-rates.js';
import { type CheaperCartNotice, createCheaperCartNotice } from '../cart/cheaper-cart-notice.js';
import { DIALOG_IDS } from '../constants.js';
import { cartStore } from '../stores/index.js';
import type { App } from './app.js';
import { getRestoredValuation } from './restored-valuation.js';

let notice: CheaperCartNotice | undefined;

/**
 * Show the notice for the cart as it is, and keep it up to date while the cart dialog is open
 * @param app - The app's handlers
 */
export function showCheaperCart(app: App): void {
    if (!notice) {
        const created = createCheaperCartNotice({
            getTrades: () => app.dataLoader.getAllTrades(),
            getTrade: key => app.dataLoader.getTradeByKey(key),
            getRates: () => getRestoredValuation(app.dataLoader.getPriceTables()) ?? NO_RATES,
            renderCart: () => { app.cart.renderCartDialog(); },
        });
        let scheduled = false;
        // A burst of cart changes (a whole plan added) compares once
        const schedule = (): void => {
            if (scheduled) { return; }
            scheduled = true;
            queueMicrotask(() => {
                scheduled = false;
                if (document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.CART}`)?.open) { created.update(); }
            });
        };
        cartStore.onChange(schedule);
        app.onShopData = schedule;
        notice = created;
    }
    notice.update();
}
