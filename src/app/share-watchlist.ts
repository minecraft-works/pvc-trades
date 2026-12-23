/**
 * Sharing the watchlist as a link (ADR-031): put the watched items in a link
 * and hand it to the share sheet or copy it (`copyText()`), and open such a link by
 * showing only those items. Loaded on demand (ADR-021) through `share-lazy.ts`.
 *
 * @module app/share-watchlist
 */

import { shareWithSystem } from '../cart/cart-share.js';
import { copyText } from '../dialogs/copy-dialog.js';
import { buildWatchlistFragment, parseWatchlistFragment, WATCHLIST_FRAGMENT_PREFIX } from '../favorites/watchlist-link.js';
import { showToast } from '../rendering/toast.js';
import { favoritesStore } from '../stores/index.js';
import type { App } from './app.js';

const SHARE_TITLE = 'PVC watchlist';

/**
 * Share the user's watchlist: the system share sheet if there is one, else the
 * clipboard (`copyText()`: a dialog to copy it from when the browser refuses)
 */
export async function shareWatchlist(): Promise<void> {
    const fragment = buildWatchlistFragment(favoritesStore.getAll().map(item => item.itemName));
    if (fragment === undefined) {
        showToast({ message: 'There is nothing to share, or the watchlist is too long to share (up to 60 items)', tone: 'alert' });
        return;
    }
    const { origin, pathname } = globalThis.location;
    const url = `${origin}${pathname}${WATCHLIST_FRAGMENT_PREFIX}${fragment}`;
    if (await shareWithSystem(url, SHARE_TITLE)) { return; }
    await copyText(url, { label: 'Watchlist link', success: 'Link copied' });
}

/**
 * Handle the text after `#watch=` of an opened link: show only its items, and
 * offer to watch them. An invalid link only shows a message.
 * @param text - The link's text
 * @param app - The app's handlers
 */
export async function openSharedWatchlist(text: string, app: App): Promise<void> {
    const names = parseWatchlistFragment(text);
    if (names.length === 0) {
        showToast({ message: 'This watchlist link is invalid or too long', tone: 'alert' });
        return;
    }
    // The filter lives in the table header, which exists once the data is shown
    await app.dataLoader.whenFresh();
    app.favoritesUI.showSharedWatchlist(names);
    showToast({
        message: names.length === 1 ? 'Showing 1 item from a shared watchlist' : `Showing ${names.length} items from a shared watchlist`,
        action: { label: 'Watch them too', run: () => { app.favoritesUI.addAll(names); } },
        timeoutMs: 10_000,
    });
}
