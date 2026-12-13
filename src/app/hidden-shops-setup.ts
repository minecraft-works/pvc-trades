/**
 * The hidden shops store (ADR-042) loads on demand (ADR-021): at startup only
 * when something is hidden, otherwise when a shop is first hidden. Until it
 * has loaded nothing is hidden. What hides a trade for the search, the price
 * alerts, the flips and the bulk planner: {@link isHiddenTrade}, or
 * {@link whenHiddenShopsKnown} for work that must not run before the store
 * is read.
 *
 * @module app/hidden-shops-setup
 */

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { HiddenShopsStore } from '../stores/hidden-shops-store.js';
import type { Trade } from '../types.js';
import { loadOnce } from './load-once.js';

let notify = (): void => { /* set by setupHiddenShops */ };
let store: HiddenShopsStore | undefined;
/** Settles once the hidden shops are known: at once when nothing was hidden */
let known: Promise<unknown> = Promise.resolve();

/** Load the store (once), e.g. to hide a shop; a failed load is tried again on the next call */
export const loadHiddenShops = loadOnce(async (): Promise<HiddenShopsStore> => {
    const { hiddenShopsStore } = await import('../stores/hidden-shops-store.js');
    hiddenShopsStore.load();
    hiddenShopsStore.onChange(() => { notify(); });
    // Kept before the listener runs, so the search it starts sees the hidden shops
    store = hiddenShopsStore;
    notify();
    return hiddenShopsStore;
});

/**
 * The hidden shops store, once loaded
 * @returns The store, or undefined while nothing was hidden in this visit
 */
export function getHiddenShops(): HiddenShopsStore | undefined {
    return store;
}

/**
 * Whether a trade is in a shop, or of an owner, the player hid (ADR-042)
 * @param trade - Trade to check
 * @returns True to leave it out
 */
export function isHiddenTrade(trade: Readonly<Trade>): boolean {
    return store?.hides(trade) ?? false;
}

/**
 * {@link isHiddenTrade}, once the hidden shops are known (the store read at startup, if anything was hidden)
 * @returns The check
 */
export async function whenHiddenShopsKnown(): Promise<(trade: Readonly<Trade>) => boolean> {
    await known;
    return isHiddenTrade;
}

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
    // A failed load hides nothing; hiding a shop tries again
    if (saved) { known = loadHiddenShops().catch(() => { /* nothing hidden then */ }); }
}
