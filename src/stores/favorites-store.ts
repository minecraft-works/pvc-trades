/**
 * Favorites Watchlist Store
 * 
 * Encapsulates favorites state with persistence to localStorage.
 * Provides methods for adding, removing, and updating watched items.
 * 
 * @module stores/favorites-store
 */

import * as v from 'valibot';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { FavoriteItem } from '../favorites/favorite-item.js';

/** One saved watchlist entry; unknown keys are kept, so settings of another version survive a save */
const FavoriteItemSchema = v.looseObject({
    itemName: v.pipe(v.string(), v.minLength(1)),
    addedAt: v.pipe(v.number(), v.safeInteger(), v.gtValue(0)),
    alert: v.optional(v.boolean()),
});

// ============================================================================
// Constants
// ============================================================================

/**
 * Normalize item name for consistent lookups
 * @param name - Raw item name to normalize
 * @returns Lowercase trimmed item name
 */
function normalizeItemName(name: string): string {
    return name.toLowerCase().trim();
}

// ============================================================================
// Favorites Store
// ============================================================================

/**
 * Centralized store for favorites watchlist state.
 * 
 * Manages:
 * - Watched items and whether their price drops alert (ADR-035)
 * - Persistence to localStorage
 * 
 * @example
 * ```typescript
 * favoritesStore.add('Diamond Pickaxe');
 * favoritesStore.has('diamond pickaxe');  // true (normalized)
 * favoritesStore.update('diamond pickaxe', { alert: false });
 * favoritesStore.remove('Diamond Pickaxe');
 * ```
 */
export class FavoritesStore {
    private _items = new Map<string, FavoriteItem>();
    private _onChangeCallbacks: (() => void)[] = [];

    // ========================================================================
    // Getters
    // ========================================================================

    /**
     * Get all favorite items (returns a copy to prevent external mutation)
     * @returns Sorted array of all favorite items, newest first
     */
    getAll(): FavoriteItem[] {
        return [...this._items.values()].toSorted((a, b) => b.addedAt - a.addedAt);
    }

    // ========================================================================
    // Item Operations
    // ========================================================================

    /**
     * Check if an item is in favorites
     * @param itemName Item name (case-insensitive)
     * @returns True if the item is in the watchlist
     */
    has(itemName: string): boolean {
        return this._items.has(normalizeItemName(itemName));
    }

    /**
     * Get a favorite item by name
     * @param itemName Item name (case-insensitive)
     * @returns Matching favorite item, or undefined if not found
     */
    get(itemName: string): FavoriteItem | undefined {
        return this._items.get(normalizeItemName(itemName));
    }

    /**
     * Add an item to favorites, with drop alerts on; re-adding keeps its alert setting
     * @param itemName Item name (case-insensitive)
     */
    add(itemName: string): void {
        const normalized = normalizeItemName(itemName);

        this._items.set(normalized, {
            ...this._items.get(normalized),
            itemName: normalized,
            addedAt: Date.now()
        });

        this._save();
        this._notifyChange();
    }

    /**
     * Remove an item from favorites
     * @param itemName Item name (case-insensitive)
     */
    remove(itemName: string): void {
        const normalized = normalizeItemName(itemName);
        if (this._items.delete(normalized)) {
            this._save();
            this._notifyChange();
        }
    }

    /**
     * Remove every item from favorites
     */
    clear(): void {
        if (this._items.size === 0) { return; }
        this._items.clear();
        this._save();
        this._notifyChange();
    }

    /**
     * Replace the whole watchlist (one save, one change notification), e.g. with the synced one (ADR-045)
     * @param items - The new watchlist
     */
    replaceAll(items: readonly FavoriteItem[]): void {
        this._items.clear();
        for (const item of items) {
            this._items.set(normalizeItemName(item.itemName), { ...item, itemName: normalizeItemName(item.itemName) });
        }
        this._save();
        this._notifyChange();
    }

    /**
     * Change the alert setting of an existing favorite, then save and notify (ADR-035)
     * @param itemName Item name (case-insensitive); an item not watched is ignored
     * @param changes Fields to change: `alert` on/off
     *
     * @example
     * favoritesStore.update('Elytra', { alert: false });
     */
    update(itemName: string, changes: Partial<Pick<FavoriteItem, 'alert'>>): void {
        const normalized = normalizeItemName(itemName);
        const existing = this._items.get(normalized);
        if (existing) {
            this._items.set(normalized, { ...existing, ...changes });
            this._save();
            this._notifyChange();
        }
    }

    // ========================================================================
    // Persistence
    // ========================================================================

    /**
     * Load favorites from localStorage
     */
    load(): void {
        try {
            this._loadFromStorage();
        } catch {
            // Invalid data - keep existing state
        }
        this._notifyChange();
    }

    /**
     * Parse and apply favorites data from localStorage, entry by entry: an
     * invalid entry is skipped instead of wiping the whole watchlist.
     */
    private _loadFromStorage(): void {
        const stored = localStorage.getItem(STORAGE_KEYS.FAVORITES);
        if (!stored) { return; }
        const parsed: unknown = JSON.parse(stored);
        if (!Array.isArray(parsed)) { return; }
        this._items.clear();
        for (const entry of parsed) {
            const result = v.safeParse(FavoriteItemSchema, entry);
            if (result.success) {
                this._items.set(normalizeItemName(result.output.itemName), result.output);
            }
        }
    }

    /**
     * Save favorites to localStorage
     */
    private _save(): void {
        try {
            const items = [...this._items.values()];
            localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(items));
        } catch {
            // Storage full or unavailable - ignore
        }
    }

    // ========================================================================
    // Change Notifications
    // ========================================================================

    /**
     * Register a callback to be called when favorites change
     * @param callback - Function invoked when the favorites list changes
     * @returns Unsubscribe function
     */
    onChange(callback: () => void): () => void {
        this._onChangeCallbacks.push(callback);
        return () => {
            const index = this._onChangeCallbacks.indexOf(callback);
            if (index !== -1) {
                this._onChangeCallbacks.splice(index, 1);
            }
        };
    }

    /**
     * Notify all change listeners
     */
    private _notifyChange(): void {
        for (const callback of this._onChangeCallbacks) {
            callback();
        }
    }

    // ========================================================================
    // Testing Support
    // ========================================================================

    /**
     * Get direct reference to items map (for testing)
     * @internal
     * @returns Direct reference to the internal favorites items map
     */
    _getItemsRef(): Map<string, FavoriteItem> {
        return this._items;
    }

    /**
     * Set items directly (for testing)
     * @param items - Array of favorite items to set directly
     * @internal
     */
    _setItems(items: FavoriteItem[]): void {
        this._items.clear();
        for (const item of items) {
            this._items.set(item.itemName, item);
        }
        this._notifyChange();
    }

    /**
     * Reset store to initial state (for testing)
     * @internal
     */
    _reset(): void {
        this._items.clear();
        this._onChangeCallbacks = [];
    }
}

/** Singleton favorites store instance */
export const favoritesStore = new FavoritesStore();

// Expose for E2E testing
globalThis.__favoritesStore = favoritesStore;
