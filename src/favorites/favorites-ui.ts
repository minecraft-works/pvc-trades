/**
 * Favorites Watchlist UI Module
 *
 * Handles:
 * - Watching an item from a row's star, at once (add or remove)
 * - Opening the watchlist dialog from its header button; its code
 *   (favorites-dialog.ts) is loaded on demand (ADR-021)
 * - Checking the price drop alerts after data changes (in the dialog's code, ADR-030, ADR-035)
 * - Favorites badge count updates
 * - Filter toggle for showing only favorites
 *
 * @module favorites/favorites-ui
 */

import { loadOnce } from '../app/load-once.js';
import type { FlipAlertContext } from '../favorites/flip-alerts.js';
import { toastLoadFailure } from '../rendering/toast.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { AlertDataSource } from './alert-notifier.js';

/** Items of a watchlist opened from a link; it stands in for the user's own while the filter is on */
let sharedWatchlist: ReadonlySet<string> | undefined;

/**
 * Check if favorites filter is active (standalone utility - no dependencies).
 * A shared watchlist only lives while the filter is on, so turning the filter
 * off drops it.
 * @returns True if the favorites column header is active (filter is on)
 */
export function isFavoritesFilterActive(): boolean {
    const headerStar = document.querySelector('.fav-col-header');
    const active = headerStar?.classList.contains('active') ?? false;
    if (!active) { sharedWatchlist = undefined; }
    return active;
}

/**
 * The shared watchlist the filter shows, if one was opened from a link
 * @returns The lower-case item names, or undefined for the user's own watchlist
 */
export function getSharedWatchlist(): ReadonlySet<string> | undefined {
    return sharedWatchlist;
}

/**
 * Dependencies for the favorites UI module
 */
export interface FavoritesUIDependencies {
    /** Store for managing favorites */
    favoritesStore: FavoritesStore;
    /** Callback to trigger search refresh after favorite changes */
    triggerSearch: () => void;
    /** Item names to suggest while typing an item to watch */
    getItemNames: () => readonly string[];
    /** Trades and prices the price alerts check, and the refresh they keep going while hidden */
    dataLoader: AlertDataSource;
    /** What the flip alert needs (ADR-044); it is checked with the price alerts, as the watchlist code is loaded after every first data load */
    flipAlert: FlipAlertContext;
}

/**
 * Favorites UI handler interface
 */
export interface FavoritesUIHandler {
    /** Update the favorites badge count */
    updateFavoritesBadge: () => void;
    /** Setup the favorites dialog event handlers */
    setupFavoritesDialog: () => void;
    /** Watch an item, or stop watching it if it is watched, and refresh the rows and badge */
    toggleFavorite: (itemName: string) => void;
    /** Open the watchlist dialog, loading its code first if needed */
    openWatchlist: () => void;
    /** Load the dialog's code (once) without opening it; a failed load is retried on the next call */
    loadDialog: () => Promise<unknown>;
    /** Check the watchlist price alerts and the flip alert after the shop data changed (loads the dialog's code first) */
    checkAlerts: () => void;
    /** How many items are watched */
    count: () => number;
    /** Stop watching every item */
    clearAll: () => void;
    /** Show only the items of a watchlist opened from a link, in place of the user's own */
    showSharedWatchlist: (names: readonly string[]) => void;
    /** Watch all these items too */
    addAll: (names: readonly string[]) => void;
}

/**
 * Update the favorites badge count (number of watched items) on the watchlist button
 * @param favoritesStore - Store containing the current favorites data
 */
function updateBadge(favoritesStore: FavoritesStore): void {
    const badge = document.querySelector('.favorites-badge');
    if (!badge) {
        return;
    }

    const count = favoritesStore.getAll().length;
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
}

/**
 * Create a favorites UI handler
 * @param dependencies - External dependencies injected from main.ts
 * @returns Handler object with favorites UI lifecycle and rendering functions
 */
export function createFavoritesUIHandler(dependencies: FavoritesUIDependencies): FavoritesUIHandler {
    const { favoritesStore, triggerSearch, getItemNames, dataLoader, flipAlert } = dependencies;

    const loadDialog = loadOnce(async () => {
        const { createFavoritesDialog } = await import('./favorites-dialog.js');
        return createFavoritesDialog({
            favoritesStore,
            getItemNames,
            dataLoader,
            flipAlert,
            onChange: afterChange,
        });
    });

    function updateFavoritesBadge(): void {
        updateBadge(favoritesStore);
    }

    function afterChange(): void {
        updateFavoritesBadge();
        triggerSearch();
    }

    function toggleFavorite(itemName: string): void {
        if (favoritesStore.has(itemName)) {
            favoritesStore.remove(itemName);
        } else {
            favoritesStore.add(itemName);
        }
        afterChange();
    }

    function setupFavoritesDialog(): void {
        document.querySelector('#close-favorites')?.addEventListener('click', () => {
            const dialog = document.querySelector('#favorites-dialog');
            if (dialog instanceof HTMLDialogElement) {
                dialog.close();
            }
        });

        document.querySelector('#open-watchlist')?.addEventListener('click', openWatchlist);
    }

    function openWatchlist(): void {
        // A failed load is told, and tried again at the next click (ADR-021)
        loadDialog().then((dialog) => { dialog.open(); }).catch(toastLoadFailure('the watchlist'));
    }

    function setFilter(on: boolean): void {
        document.querySelector('.fav-col-header')?.classList.toggle('active', on);
        triggerSearch();
    }

    function clearAll(): void {
        favoritesStore.clear();
        afterChange();
    }

    function showSharedWatchlist(names: readonly string[]): void {
        sharedWatchlist = new Set(names);
        setFilter(true);
    }

    function addAll(names: readonly string[]): void {
        // The user's own list takes over from the shared one
        sharedWatchlist = undefined;
        for (const name of names) { favoritesStore.add(name); }
        afterChange();
    }

    return {
        updateFavoritesBadge,
        setupFavoritesDialog,
        toggleFavorite,
        openWatchlist,
        loadDialog,
        clearAll,
        showSharedWatchlist,
        addAll,
        count: () => favoritesStore.getAll().length,
        // A failed load is retried at the next data change
        checkAlerts: () => void loadDialog().then(dialog => { dialog.checkAlerts(); }).catch(() => { /* see above */ }),
    };
}
