/**
 * What the cart dialog loads when it first opens, in one chunk (ADR-021):
 * the cheaper cart notice, and then the slide and swipe of its Cart/Route
 * tabs (their own chunk, shared with the help: loaded from here, so the
 * initial chunk does not list it).
 *
 * @module app/cart-lazy
 */

import type { App } from './app.js';
import { showCheaperCart } from './cheaper-cart.js';

/**
 * The cart dialog opened: slide its tabs (cart-tabs.ts still selects them) and show the cheaper cart notice
 * @param app - The app's handlers
 */
export function cartOpened(app: App): void {
    const tablist = document.querySelector<HTMLElement>('.cart-tabs');
    const host = document.querySelector<HTMLElement>('.cart-content');
    if (tablist && host) {
        import('../dialogs/tab-swipe.js').then(({ attachTabSlide }) => { attachTabSlide({ tablist, host }); })
            .catch(() => { /* the tabs switch at once without it; tried again on the next opening */ });
    }
    showCheaperCart(app);
}
