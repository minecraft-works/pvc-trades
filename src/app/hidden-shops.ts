/**
 * Hiding a shop or owner from the results, and showing it again, each with
 * a toast that can undo it (ADR-041). Only lazy code (the row menu, the
 * Buying menu's hidden shops) uses it.
 *
 * @module app/hidden-shops
 */

import { showToast } from '../rendering/toast.js';
import type { HiddenShop } from '../search/hidden-shops.js';
import { describeHiddenShop } from '../search/hide-shop.js';
import type { HiddenShopsStore } from '../stores/hidden-shops-store.js';
import { loadHiddenShops } from './hidden-shops-setup.js';

/**
 * Use the store, loading it first if needed
 * @param use - Called with the store
 */
function withHiddenShops(use: (store: HiddenShopsStore) => void): void {
    loadHiddenShops().then(use).catch((error: unknown) => {
        console.warn('Failed to load the hidden shops:', error);
    });
}

/**
 * Hide a shop or owner from the results, with an Undo toast
 * @param entry - Shop or owner to hide
 */
export function hideShop(entry: HiddenShop): void {
    withHiddenShops((store) => {
        if (!store.add(entry)) { return; }
        showToast({
            message: `Hidden: ${describeHiddenShop(entry)}`,
            action: { label: 'Undo', run: () => { store.remove(entry); } },
        });
    });
}

/**
 * Show a hidden shop or owner in the results again, with an Undo toast
 * @param entry - Shop or owner to show
 */
export function unhideShop(entry: HiddenShop): void {
    withHiddenShops((store) => {
        if (!store.remove(entry)) { return; }
        showToast({
            message: `Showing again: ${describeHiddenShop(entry)}`,
            action: { label: 'Undo', run: () => { store.add(entry); } },
        });
    });
}
