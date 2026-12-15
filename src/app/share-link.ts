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
import { showToast } from '../rendering/toast.js';
import { cartStore } from '../stores/index.js';
import { routeProgressStore } from '../stores/route-progress-store.js';
import type { App } from './app.js';

/** Show the cart dialog on its Cart tab, through its own buttons (no import of the cart setup, which loads this chunk) */
function showCart(): void {
    refreshCartButtonStates();
    document.querySelector<HTMLElement>('#tab-cart')?.click();
    document.querySelector<HTMLElement>('#open-cart')?.click();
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
    // A stored copy is only shown until the refresh that follows: the link is matched with current trades
    await app.dataLoader.whenFresh();
    const resolved = resolveShare(payload, {
        byKey: key => app.dataLoader.getTradeByKey(key),
        all: () => app.dataLoader.getAllTrades(),
    });
    showCartImport({
        resolved,
        title: payload.n,
        cartCount: cartStore.uniqueCount,
        onReplace: () => {
            cartStore.replaceAll(resolved.items);
            routeProgressStore.resetProgress();
            showCart();
        },
        onAdd: () => {
            cartStore.replaceAll(mergeCarts(cartStore.items, resolved.items));
            showCart();
        },
    });
}
