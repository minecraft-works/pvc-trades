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
 * Take a share link out of the address: return what it carries and remove the
 * fragment from the URL, so that no history entry keeps the link and Back
 * never opens it again.
 * @returns The kind and the text after `#cart=` or `#watch=`, or undefined when the address has no share link
 */
function takeShareFragment(): { readonly kind: 'cart' | 'watch'; readonly text: string } | undefined {
    const { hash, pathname, search } = globalThis.location;
    // The prefixes are SHARE.FRAGMENT_PREFIX of share-limits.ts and WATCHLIST_FRAGMENT_PREFIX of
    // watchlist-link.ts, written out to keep those modules lazy
    for (const [kind, prefix] of [['cart', '#cart='], ['watch', '#watch=']] as const) {
        if (!hash.startsWith(prefix)) { continue; }
        history.replaceState(history.state, '', pathname + search);
        return { kind, text: hash.slice(prefix.length) };
    }
    return undefined;
}

/**
 * Share the cart: called when the Share button is clicked
 */
export function shareCartClicked(): void {
    attempt(() => loadShare().then(chunk => chunk.shareCart()), 'Could not share the cart');
}

/**
 * Share the watchlist as a link: called from the watchlist button's menu
 */
export function shareWatchlistClicked(): void {
    attempt(() => loadShare().then(chunk => chunk.shareWatchlist()), 'Could not share the watchlist');
}

/**
 * Open the cart and watchlist links of the address: the one the page was opened with and links
 * pasted into the open page. Must run before the URL sync starts, so that the
 * sync never copies the fragment into a new history entry.
 * @param app - The app's handlers
 */
export function setupShare(app: App): void {
    const open = (link: { readonly kind: 'cart' | 'watch'; readonly text: string } | undefined): void => {
        if (link?.kind === 'cart') {
            const { text } = link;
            attempt(() => loadShare().then(chunk => chunk.openSharedLink(text, app)), 'Could not open the cart link');
        } else if (link?.kind === 'watch') {
            const { text } = link;
            attempt(() => loadShare().then(chunk => chunk.openSharedWatchlist(text, app)), 'Could not open the watchlist link');
        }
    };
    open(takeShareFragment());
    globalThis.addEventListener('hashchange', () => { open(takeShareFragment()); });
}
