/**
 * Favorites Watchlist UI Module
 *
 * Handles:
 * - Favorites dialog listing all favorites (list in favorites-list.ts,
 *   its input in favorites-list-input.ts)
 * - Favorites badge count updates
 * - Filter toggle for showing only favorites
 *
 * @module favorites/favorites-ui
 */

import { openDialog } from '../dialogs/dialog-utilities.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import { enterEditMode, NEW_ITEM_INPUT_ID } from './favorites-list.js';
import { createFavoritesListInput } from './favorites-list-input.js';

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
    /** Render the favorites dialog content */
    renderFavoritesDialog: () => void;
    /** Open the favorites dialog for a specific item (highlight if exists, pre-fill if new) */
    openDialogForItem: (itemName: string) => void;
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
    const { favoritesStore, triggerSearch, getItemNames } = dependencies;

    const listInput = createFavoritesListInput({
        favoritesStore,
        getItemNames,
        onChange: () => {
            updateFavoritesBadge();
            triggerSearch();
        },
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

        document.querySelector('.favorites-content')?.addEventListener('click', listInput.handleClick);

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
        // First render and open the dialog
        listInput.render();
        openDialog('favorites-dialog');

        const list = document.querySelector('.favorites-list');
        if (!list) {
            return;
        }

        // Normalize to match how items are stored (lowercase, trimmed)
        const normalizedName = itemName.toLowerCase().trim();
        const existingRow = list.querySelector(`[data-item="${CSS.escape(normalizedName)}"]`);

        if (existingRow instanceof HTMLElement) {
            // Item exists - scroll to it and enter edit mode
            existingRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
            enterEditMode(existingRow);
            return;
        }
        // Item doesn't exist - pre-fill the add form
        const addInput = list.querySelector(`#${NEW_ITEM_INPUT_ID}`);
        if (addInput instanceof HTMLInputElement) {
            addInput.value = itemName;
            addInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
            addInput.focus();
            addInput.select();
        }
    }

    return {
        updateFavoritesBadge,
        setupFavoritesDialog,
        openDialogForItem,
        renderFavoritesDialog: listInput.render,
        updateDealsBadge: updateDealsBadgeElement,
    };
}
