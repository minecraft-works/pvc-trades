/**
 * Hidden shops store: the shops and owners a player chose not to see in the
 * results, kept in localStorage. A personal view only: the shop data worker
 * never reads it, so prices and the Deal % stay the same (ADR-042). Loaded on
 * demand through app/hidden-shops-setup.ts; use it through `hiddenShops`
 * there, which reads it from localStorage first.
 *
 * @module stores/hidden-shops-store
 */

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { createHiddenShopMatcher, type HiddenShop, hiddenShopKey, parseHiddenShop } from '../search/hidden-shops.js';
import type { Trade } from '../types.js';

/**
 * Holds the hidden shops and owners and tells listeners when they change.
 *
 * @example
 * hiddenShopsStore.add({ kind: 'owner', owner: 'Ann' });
 * hiddenShopsStore.hides(tradeOfAnn); // true
 */
export class HiddenShopsStore {
    private entries: readonly HiddenShop[] = [];
    private matcher = createHiddenShopMatcher([]);
    private readonly listeners: (() => void)[] = [];

    /**
     * Hidden shops and owners, oldest first
     * @returns The entries
     */
    getAll(): readonly HiddenShop[] {
        return this.entries;
    }

    /**
     * Whether a trade is in a hidden shop or of a hidden owner
     * @param trade - Trade to check
     * @returns True to leave it out of the results
     */
    hides(trade: Readonly<Trade>): boolean {
        return this.matcher(trade);
    }

    /**
     * Hide a shop or owner
     * @param entry - Shop or owner
     * @returns False when it was hidden already
     */
    add(entry: HiddenShop): boolean {
        const key = hiddenShopKey(entry);
        if (this.entries.some(existing => hiddenShopKey(existing) === key)) { return false; }
        this.replace([...this.entries, entry]);
        return true;
    }

    /**
     * Show a shop or owner again
     * @param entry - Shop or owner
     * @returns False when it was not hidden
     */
    remove(entry: HiddenShop): boolean {
        const key = hiddenShopKey(entry);
        const kept = this.entries.filter(existing => hiddenShopKey(existing) !== key);
        if (kept.length === this.entries.length) { return false; }
        this.replace(kept);
        return true;
    }

    /**
     * Replace every entry, e.g. with the synced ones (ADR-045); the same shop or owner twice counts once
     * @param entries - Shops and owners to hide
     */
    replaceAll(entries: readonly HiddenShop[]): void {
        this.replace([...new Map(entries.map(entry => [hiddenShopKey(entry), entry])).values()]);
    }

    /** Load the entries from localStorage; an invalid entry is skipped, unreadable storage keeps none */
    load(): void {
        try {
            const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.HIDDEN_SHOPS) ?? '[]');
            const entries = Array.isArray(parsed) ? parsed.flatMap((entry: unknown) => parseHiddenShop(entry) ?? []) : [];
            this.set(entries);
        } catch {
            this.set([]);
        }
    }

    /**
     * Register a callback for changes
     * @param callback - Called after every change
     */
    onChange(callback: () => void): void {
        this.listeners.push(callback);
    }

    private replace(entries: readonly HiddenShop[]): void {
        try {
            // Nothing hidden: the next visit doesn't load this store at all
            if (entries.length > 0) {
                localStorage.setItem(STORAGE_KEYS.HIDDEN_SHOPS, JSON.stringify(entries));
            } else {
                localStorage.removeItem(STORAGE_KEYS.HIDDEN_SHOPS);
            }
        } catch {
            // Storage full or unavailable: hidden for this visit only
        }
        this.set(entries);
    }

    private set(entries: readonly HiddenShop[]): void {
        this.entries = entries;
        this.matcher = createHiddenShopMatcher(entries);
        for (const listener of this.listeners) { listener(); }
    }
}

/** The app's hidden shops and owners */
export const hiddenShopsStore = new HiddenShopsStore();
