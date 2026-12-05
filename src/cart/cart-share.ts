/**
 * The cart dialog's Share button (ADR-031): put the cart in a link and hand
 * it to the system share sheet, the clipboard, or show it for copying.
 * Loaded on demand (ADR-021).
 *
 * @module cart/cart-share
 */

import { getElement } from '../rendering/dom.js';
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
 * Hide the link field and forget the link
 */
function hideLinkField(): void {
    const field = getElement<HTMLInputElement>('share-cart-url');
    field.hidden = true;
    field.value = '';
}

/**
 * Show the link in a field, selected, for when nothing can copy it. The field
 * goes away again when the cart changes or its dialog closes, so a stale link
 * cannot be copied.
 * @param url - The link
 */
function showLinkField(url: string): void {
    const field = getElement<HTMLInputElement>('share-cart-url');
    field.value = url;
    field.hidden = false;
    field.focus();
    field.select();
    const unsubscribe = cartStore.onChange(() => {
        unsubscribe();
        hideLinkField();
    });
    getElement('cart-dialog').addEventListener('close', () => {
        unsubscribe();
        hideLinkField();
    }, { once: true });
}

/**
 * Share the cart as a link: system share sheet if there is one, else the
 * clipboard (with a toast), else a field to copy from.
 */
export async function shareCart(): Promise<void> {
    hideLinkField();
    const url = await buildCartLink();
    if (url === undefined) {
        showToast({ message: `This cart is too large to share (up to ${SHARE.MAX_ITEMS} trades)`, tone: 'alert' });
        return;
    }
    if (await shareWithSystem(url)) { return; }
    const long = url.length - SHARE.FRAGMENT_PREFIX.length > SHARE.WARN_CHARS;
    try {
        await navigator.clipboard.writeText(url);
        showToast({ message: long ? 'Link copied. It is long: some chat apps cut long links' : 'Link copied' });
    } catch {
        showLinkField(url);
    }
}
