/**
 * Opening a shared cart link (ADR-031): decode it, match it with the trades
 * sold now and ask what to do. Loaded on demand (ADR-021) by `share-setup.ts`.
 *
 * @module app/share-link
 */

import { refreshCartButtonStates } from '../cart/cart-actions.js';
import { showCartImport } from '../cart/cart-import-dialog.js';
import { decodeShare } from '../cart/share-codec.js';
import { mergeCarts, resolveShare } from '../cart/share-resolve.js';
import { SHOPS_LOADED_EVENT } from '../constants.js';
import { showToast } from '../rendering/toast.js';
import { cartStore, navigationStore } from '../stores/index.js';
import type { App } from './app.js';
import { openCartDialog } from './cart-setup.js';
import { switchTab } from './cart-tabs.js';

/**
 * Wait for the shop data, which a link is compared with
 * @param app - The app's handlers
 * @returns Settles once the trades are loaded (also after a failed first load that is retried)
 */
function shopsLoaded(app: App): Promise<void> {
    if (app.dataLoader.getAllTrades().length > 0) { return Promise.resolve(); }
    return new Promise(resolve => { document.addEventListener(SHOPS_LOADED_EVENT, () => { resolve(); }, { once: true }); });
}

/**
 * Handle the text after `#cart=` of an opened link. An invalid link only shows
 * a message; a valid one opens the import dialog (once the shop data is there)
 * and changes nothing until the user chooses.
 * @param text - `<version>.<payload>` from the link
 * @param app - The app's handlers
 */
export async function openSharedLink(text: string, app: App): Promise<void> {
    const payload = await decodeShare(text);
    if (!payload) {
        showToast({ message: 'This cart link is invalid or too long', tone: 'alert' });
        return;
    }
    await shopsLoaded(app);
    const resolved = resolveShare(payload, {
        byKey: key => app.dataLoader.getTradeByKey(key),
        all: () => app.dataLoader.getAllTrades(),
    });
    const done = (): void => {
        refreshCartButtonStates();
        switchTab(app, 'cart');
        openCartDialog(app, false);
    };
    showCartImport({
        resolved,
        title: payload.n,
        cartCount: cartStore.uniqueCount,
        onReplace: () => {
            cartStore.replaceAll(resolved.items);
            navigationStore.resetProgress();
            done();
        },
        onAdd: () => {
            cartStore.replaceAll(mergeCarts(cartStore.items, resolved.items));
            done();
        },
    });
}
