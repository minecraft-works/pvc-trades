/**
 * Favorites Watchlist UI Module
 *
 * Handles:
 * - Opening the watchlist dialog, whose code (favorites-dialog.ts) is loaded
 *   on demand (ADR-021)
 * - Checking the price alerts after data changes (in the dialog's code, ADR-030)
 * - Favorites badge count updates
 * - Filter toggle for showing only favorites
 *
 * @module favorites/favorites-ui
 */

import { loadOnce } from '../app/load-once.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { AlertDataSource } from './alert-notifier.js';

/**
 * Check if favorites filter is active (standalone utility - no dependencies)
 * @returns True if the favorites column header is active (filter is on)
 */
export function isFavoritesFilterActive(): boolean {
    const headerStar = document.querySelector('.fav-col-header');
    return headerStar?.classList.contains('active') ?? false;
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
}

/**
 * Favorites UI handler interface
 */
export interface FavoritesUIHandler {
    /** Update the favorites badge count */
    updateFavoritesBadge: () => void;
    /** Update the deals badge with count of trades meeting thresholds */
    updateDealsBadge: (dealsCount: number) => void;
    /** Setup the favorites dialog event handlers */
    setupFavoritesDialog: () => void;
    /** Open the favorites dialog for a specific item (highlight if exists, pre-fill if new), loading its code first if needed */
    openDialogForItem: (itemName: string) => void;
    /** Load the dialog's code (once) without opening it; a failed load is retried on the next call */
    loadDialog: () => Promise<unknown>;
    /** Check the watchlist price alerts after the shop data changed (loads the dialog's code first) */
    checkAlerts: () => void;
}

/**
 * Update the favorites badge count (number of watched items)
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
    // Reset deals highlight when updating favorites count
    badge.classList.remove('has-deals');
}

/**
 * Update the deals badge with count of trades meeting thresholds
 * @param dealsCount - Number of trades currently meeting watchlist thresholds
 */
function updateDealsBadgeElement(dealsCount: number): void {
    const badge = document.querySelector('.favorites-badge');
    if (!badge) {
        return;
    }

    badge.textContent = String(dealsCount);
    badge.classList.toggle('hidden', dealsCount === 0);
    badge.classList.toggle('has-deals', dealsCount > 0);
}

/**
 * Create a favorites UI handler
 * @param dependencies - External dependencies injected from main.ts
 * @returns Handler object with favorites UI lifecycle and rendering functions
 */
export function createFavoritesUIHandler(dependencies: FavoritesUIDependencies): FavoritesUIHandler {
    const { favoritesStore, triggerSearch, getItemNames, dataLoader } = dependencies;

    const loadDialog = loadOnce(async () => {
        const { createFavoritesDialog } = await import('./favorites-dialog.js');
        return createFavoritesDialog({
            favoritesStore,
            getItemNames,
            dataLoader,
            onChange: () => {
                updateFavoritesBadge();
                triggerSearch();
            },
        });
    });

    function updateFavoritesBadge(): void {
        updateBadge(favoritesStore);
    }

    function setupFavoritesDialog(): void {
        document.querySelector('#close-favorites')?.addEventListener('click', () => {
            const dialog = document.querySelector('#favorites-dialog');
            if (dialog instanceof HTMLDialogElement) {
                dialog.close();
            }
        });

        document.querySelector('#add-to-watchlist')?.addEventListener('click', () => {
            const searchInput = document.querySelector('#searchWant');
            const query = searchInput instanceof HTMLInputElement ? searchInput.value.trim() : '';
            openDialogForItem(query);
        });
    }

    /**
     * Open the favorites dialog with a specific item selected or pre-filled
     * @param itemName - Item name to scroll-to and edit (if exists) or pre-fill (if new)
     */
    function openDialogForItem(itemName: string): void {
        loadDialog().then((dialog) => { dialog.openForItem(itemName); }).catch((error: unknown) => {
            console.warn('Failed to open the watchlist:', error);
        });
    }

    return {
        updateFavoritesBadge,
        setupFavoritesDialog,
        openDialogForItem,
        loadDialog,
        updateDealsBadge: updateDealsBadgeElement,
        // A failed load is retried at the next data change
        checkAlerts: () => void loadDialog().then(dialog => { dialog.checkAlerts(); }).catch(() => { /* see above */ }),
    };
}
