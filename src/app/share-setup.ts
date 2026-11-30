/**
 * Shareable carts (ADR-031): the Share button, and opening a cart link. The
 * work happens in lazy chunks (`cart/cart-share.ts`, `app/share-link.ts`); this
 * module is only what must run at startup, and is kept small (ADR-021).
 *
 * @module app/share-setup
 */

import { SHARE_FRAGMENT_PREFIX, SHOPS_LOADED_EVENT } from '../constants.js';
import { showToast } from '../rendering/toast.js';
import type { App } from './app.js';
import { getElement } from './dom.js';

/**
 * Take a cart link out of the address: return what follows `#cart=` and remove
 * the fragment from the URL, so that no history entry keeps the link and Back
 * never imports it again.
 * @returns The text after `#cart=`, or undefined when the address has no cart link
 */
function takeShareFragment(): string | undefined {
    const { hash, pathname, search } = globalThis.location;
    if (!hash.startsWith(SHARE_FRAGMENT_PREFIX)) { return undefined; }
    history.replaceState(history.state, '', pathname + search);
    return hash.slice(SHARE_FRAGMENT_PREFIX.length);
}

/**
 * Show a message when a lazy part of sharing fails to load or run
 * @param task - The work
 */
function guard(task: Promise<unknown>): void {
    task.catch(() => { showToast({ message: 'Sharing is not available right now', tone: 'alert' }); });
}

/** Tell the share code that the shop data has loaded: a cart link waits for it */
export function notifyShopsLoaded(): void {
    document.dispatchEvent(new Event(SHOPS_LOADED_EVENT));
}

/**
 * Wire up the cart dialog's Share button and the opening of cart links: the one
 * the page was opened with and links pasted into the open page. Must run before
 * the URL sync starts, so that the sync never copies the fragment into a new
 * history entry.
 * @param app - The app's handlers
 */
export function setupShare(app: App): void {
    const open = (link: string | undefined): void => {
        if (link !== undefined) { guard(import('./share-link.js').then(chunk => chunk.openSharedLink(link, app))); }
    };

    open(takeShareFragment());
    globalThis.addEventListener('hashchange', () => { open(takeShareFragment()); });
    getElement('share-cart').addEventListener('click', () => {
        guard(import('../cart/cart-share.js').then(chunk => chunk.shareCart()));
    });
}
