/**
 * The cart dialog's Share button (ADR-031): put the cart in a link and hand
 * it to the system share sheet, or copy it (`copyText()`).
 * Loaded on demand (ADR-021).
 *
 * @module cart/cart-share
 */

import { copyText } from '../dialogs/copy-dialog.js';
import { showToast } from '../rendering/toast.js';
import { cartStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';
import { encodeShare } from './share-codec.js';
import { SHARE } from './share-limits.js';

const SHARE_TITLE = 'PVC shopping cart';

/**
 * The link for the current cart
 * @returns The link, or undefined when the cart is empty or too large to share
 */
async function buildCartLink(): Promise<string | undefined> {
    const items = cartStore.items.filter(item => item.quantity > 0);
    const encoded = await encodeShare({ i: items.map(item => [getTradeKey(item.trade), item.quantity]) });
    const { origin, pathname } = globalThis.location;
    return encoded === undefined ? undefined : `${origin}${pathname}${SHARE.FRAGMENT_PREFIX}${encoded}`;
}

/**
 * Offer the link to the system share sheet
 * @param url - The link
 * @param title - Title the share sheet shows
 * @returns True when the user shared it or dismissed the sheet; false when there is no share sheet
 */
export async function shareWithSystem(url: string, title: string = SHARE_TITLE): Promise<boolean> {
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || !navigator.canShare({ url })) { return false; }
    try {
        await navigator.share({ title, url });
        return true;
    } catch (error) {
        return error instanceof DOMException && error.name === 'AbortError';
    }
}

/**
 * Share the cart as a link: the system share sheet if there is one, else the
 * clipboard (`copyText()`: a dialog to copy it from when the browser refuses)
 */
export async function shareCart(): Promise<void> {
    const url = await buildCartLink();
    if (url === undefined) {
        showToast({ message: `This cart is too large to share (up to ${SHARE.MAX_ITEMS} trades)`, tone: 'alert' });
        return;
    }
    if (await shareWithSystem(url)) { return; }
    const long = url.length - SHARE.FRAGMENT_PREFIX.length > SHARE.WARN_CHARS;
    await copyText(url, { label: 'Cart link', success: long ? 'Link copied. It is long: some chat apps cut long links' : 'Link copied' });
}