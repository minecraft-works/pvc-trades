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
import { hiddenShops } from './hidden-shops-setup.js';

function warn(error: unknown): void {
    console.warn('Failed to load the hidden shops:', error);
}

/**
 * Hide a shop or owner from the results, with an Undo toast
 * @param entry - Shop or owner to hide
 */
export function hideShop(entry: HiddenShop): void {
    hiddenShops.use((store) => {
        if (!store.add(entry)) { return; }
        showToast({
            message: `Hidden: ${describeHiddenShop(entry)}`,
            action: { label: 'Undo', run: () => { store.remove(entry); } },
        });
    }, warn);
}

/**
 * Show a hidden shop or owner in the results again, with an Undo toast
 * @param entry - Shop or owner to show
 */
export function unhideShop(entry: HiddenShop): void {
    hiddenShops.use((store) => {
        if (!store.remove(entry)) { return; }
        showToast({
            message: `Showing again: ${describeHiddenShop(entry)}`,
            action: { label: 'Undo', run: () => { store.add(entry); } },
        });
    }, warn);
}
