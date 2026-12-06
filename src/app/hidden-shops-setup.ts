/**
 * The hidden shops store (ADR-041) loads on demand (ADR-021): at startup only
 * when something is hidden, otherwise when a shop is first hidden. Until it
 * has loaded nothing is hidden.
 *
 * @module app/hidden-shops-setup
 */

import { STORAGE_KEYS } from '../constants.js';
import type { HiddenShopsStore } from '../stores/hidden-shops-store.js';
import { loadOnceKeeping } from './load-once.js';

let notify = (): void => { /* set by setupHiddenShops */ };

/** The hidden shops store, read from localStorage once loaded; its changes go to the listener of {@link setupHiddenShops} */
export const hiddenShops = loadOnceKeeping(async (): Promise<HiddenShopsStore> => {
    const { hiddenShopsStore } = await import('../stores/hidden-shops-store.js');
    hiddenShopsStore.load();
    hiddenShopsStore.onChange(() => { notify(); });
    notify();
    return hiddenShopsStore;
});

/**
 * Load the store at once when something is hidden, and tell `onChange` when it loads or changes
 * @param onChange - Called after the store loaded and after every change, e.g. to search again
 */
export function setupHiddenShops(onChange: () => void): void {
    notify = onChange;
    let saved = false;
    try {
        saved = localStorage.getItem(STORAGE_KEYS.HIDDEN_SHOPS) !== null;
    } catch {
        // Storage unavailable: nothing was hidden
    }
    if (saved) { hiddenShops.load().catch(() => { /* tried again when a shop is hidden */ }); }
}
