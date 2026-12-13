/**
 * The cheaper cart notice (ADR-041 section 6), wired when the cart dialog
 * first opens. Only app/cart-lazy.ts imports this module, and cart-setup.ts
 * loads that with `import()`, so
 * the comparison, the planner and the currency graph stay out of the initial
 * bundle (ADR-021).
 *
 * Shops the player hid are never suggested (ADR-042), and offers paid in
 * goods only for an item nobody sells for money, as in the bulk buy planner.
 * Nothing is compared before the data is current (`whenFresh()`): the
 * service worker's stored copy may be days old, and a swap made from it
 * would put trades in the cart that are gone or dearer. From then on it
 * compares again whenever the cart changes or new shop data arrives, while
 * the cart dialog is open on its Cart tab.
 *
 * @module app/cheaper-cart
 */

import { createCurrencyTest, NO_RATES } from '../bulk/bulk-rates.js';
import { createCheaperCartNotice } from '../cart/cheaper-cart-notice.js';
import { DIALOG_IDS } from '../constants/selectors.js';
import { cartStore } from '../stores/index.js';
import { getValuationSettings } from '../stores/valuation-settings.js';
import type { Item } from '../types.js';
import { getCoreCurrencies } from '../valuation/currency-graph.js';
import type { App } from './app.js';
import { isHiddenTrade, whenHiddenShopsKnown } from './hidden-shops-setup.js';
import { getRestoredValuation } from './restored-valuation.js';

const CART_TAB_ID = 'tab-content-cart';

/** Compares the cart again soon, if it can be seen; set up on first use */
let scheduleUpdate: (() => void) | undefined;

/**
 * Whether the notice can be seen: the cart dialog is open on its Cart tab
 * @returns True when it is
 */
function isCartTabShown(): boolean {
    return document.querySelector<HTMLDialogElement>(`#${DIALOG_IDS.CART}`)?.open === true
        && document.querySelector(`#${CART_TAB_ID}`)?.classList.contains('active') === true;
}

/**
 * Create the notice and its triggers: the data becoming current, cart
 * changes, new shop data and switching to the Cart tab
 * @param app - The app's handlers
 * @returns What compares the cart again soon
 */
function createNotice(app: App): () => void {
    let isCurrency: ((item: Readonly<Item>) => boolean) | undefined;
    // Only called once the data is current, so the core currencies are read
    const isMoney = (item: Readonly<Item>): boolean => {
        const settings = getValuationSettings();
        isCurrency ??= createCurrencyTest(getCoreCurrencies(settings), settings.blockConversions);
        return isCurrency(item);
    };
    const notice = createCheaperCartNotice({
        getTrades: () => app.dataLoader.getAllTrades(),
        getTrade: key => app.dataLoader.getTradeByKey(key),
        getRates: () => getRestoredValuation(app.dataLoader.getPriceTables()) ?? NO_RATES,
        renderCart: () => { app.cart.renderCartDialog(); },
        isExcluded: isHiddenTrade,
        isCurrency: isMoney,
    });
    let fresh = false;
    let scheduled = false;
    // A burst of cart changes (a whole plan added) compares once
    const schedule = (): void => {
        if (!fresh || scheduled) { return; }
        scheduled = true;
        queueMicrotask(() => {
            scheduled = false;
            if (isCartTabShown()) { notice.update(); }
        });
    };
    cartStore.onChange(schedule);
    const tab = document.querySelector(`#${CART_TAB_ID}`);
    if (tab) { new MutationObserver(schedule).observe(tab, { attributeFilter: ['class'] }); }
    // Hidden shops are never suggested, so they must be known too (ADR-042)
    void Promise.all([app.dataLoader.whenFresh(), whenHiddenShopsKnown()]).then(() => {
        fresh = true;
        app.onShopData = schedule;
        schedule();
    });
    return schedule;
}

/**
 * Show the notice for the cart as it is, once the data is current, and keep
 * it up to date while the cart dialog is open on its Cart tab
 * @param app - The app's handlers
 */
export function showCheaperCart(app: App): void {
    scheduleUpdate ??= createNotice(app);
    scheduleUpdate();
}
