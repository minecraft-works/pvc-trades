/**
 * Shareable carts (ADR-031): the Share button, and opening a cart link. The
 * work happens in one lazy chunk (`app/share-lazy.ts`); this module is only
 * what must run at startup, and is kept small (ADR-021).
 *
 * @module app/share-setup
 */

import { showToast } from '../rendering/toast.js';
import type { App } from './app.js';
import { loadOnce } from './load-once.js';

const loadShare = loadOnce(() => import('./share-lazy.js'));

/**
 * Run a lazy part of sharing; if it fails (the code could not be loaded), say so
 * and offer to try again, so that a link already taken out of the address is not lost
 * @param task - The work
 * @param message - What to tell the user on failure
 */
function attempt(task: () => Promise<unknown>, message: string): void {
    task().catch(() => {
        showToast({ message, tone: 'alert', action: { label: 'Retry', run: () => { attempt(task, message); } } });
    });
}

/**
 * Take a cart link out of the address: return what follows `#cart=` and remove
 * the fragment from the URL, so that no history entry keeps the link and Back
 * never imports it again.
 * @returns The text after `#cart=`, or undefined when the address has no cart link
 */
function takeShareFragment(): string | undefined {
    const { hash, pathname, search } = globalThis.location;
    // The prefix is SHARE.FRAGMENT_PREFIX of share-limits.ts, written out to keep that module lazy
    if (!hash.startsWith('#cart=')) { return undefined; }
    history.replaceState(history.state, '', pathname + search);
    return hash.slice('#cart='.length);
}

/**
 * Share the cart: called when the Share button is clicked
 */
export function shareCartClicked(): void {
    attempt(() => loadShare().then(chunk => chunk.shareCart()), 'Could not share the cart');
}

/**
 * Open the cart links of the address: the one the page was opened with and links
 * pasted into the open page. Must run before the URL sync starts, so that the
 * sync never copies the fragment into a new history entry.
 * @param app - The app's handlers
 */
export function setupShare(app: App): void {
    const open = (link: string | undefined): void => {
        if (link !== undefined) {
            attempt(() => loadShare().then(chunk => chunk.openSharedLink(link, app)), 'Could not open the cart link');
        }
    };
    open(takeShareFragment());
    globalThis.addEventListener('hashchange', () => { open(takeShareFragment()); });
}
