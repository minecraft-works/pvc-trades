/**
 * Favorites Watchlist UI Module
 *
 * Handles:
 * - Favorites popover for adding/editing favorites with thresholds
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
import {
    FAVORITE_POPOVER_SELECTOR,
    type FavoritesUIState,
    hidePopover,
    positionAndShowPopover,
    readThresholdFromPopover,
    updatePopoverUI} from './favorites-popover.js';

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
    /** Show the favorite popover positioned near a button */
    showFavoritePopover: (button: HTMLElement, itemName: string) => void;
    /** Hide the favorite popover */
    hideFavoritePopover: () => void;
    /** Update the favorites badge count */
    updateFavoritesBadge: () => void;
    /** Update the deals badge with count of trades meeting thresholds */
    updateDealsBadge: (dealsCount: number) => void;
    /** Setup the favorites dialog and popover event handlers */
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

    // Local state for the popover
    const state: FavoritesUIState = {
        activePopoverItemName: undefined,
        handlePopoverOutsideClick: undefined
    };

    function hideFavoritePopover(): void {
        hidePopover(state);
    }

    // Create the outside click handler
    state.handlePopoverOutsideClick = (event: MouseEvent): void => {
        const popover = document.querySelector(FAVORITE_POPOVER_SELECTOR);
        if (!(event.target instanceof HTMLElement)) { return; }
        const target = event.target;
        if (popover && !popover.contains(target) && !target.classList.contains('favorite-star')) {
            hideFavoritePopover();
        }
    };

    function showFavoritePopover(button: HTMLElement, itemName: string): void {
        const popover = document.querySelector(FAVORITE_POPOVER_SELECTOR);
        if (!(popover instanceof HTMLElement)) {
            return;
        }

        state.activePopoverItemName = itemName;
        updatePopoverUI(popover, itemName, favoritesStore);
        positionAndShowPopover(popover, button);

        // Close when clicking outside (use setTimeout to avoid immediate close)
        setTimeout(() => {
            if (state.handlePopoverOutsideClick) {
                document.addEventListener('click', state.handlePopoverOutsideClick);
            }
        }, 0);
    }

    function saveFavoriteFromPopover(): void {
        if (!state.activePopoverItemName) {
            return;
        }
        const popover = document.querySelector(FAVORITE_POPOVER_SELECTOR);
        if (!(popover instanceof HTMLElement)) {
            return;
        }

        const maxDeviation = readThresholdFromPopover(popover);
        favoritesStore.add(state.activePopoverItemName, maxDeviation);
        hideFavoritePopover();
        triggerSearch();
        updateBadge(favoritesStore);
    }

    function removeFavoriteFromPopover(): void {
        if (!state.activePopoverItemName) {
            return;
        }
        favoritesStore.remove(state.activePopoverItemName);
        hideFavoritePopover();
        triggerSearch();
        updateBadge(favoritesStore);
    }

    function updateFavoritesBadge(): void {
        updateBadge(favoritesStore);
    }

    /** Wire popover button handlers */
    function setupPopoverHandlers(): void {
        const popover = document.querySelector(FAVORITE_POPOVER_SELECTOR);
        if (!popover) {
            return;
        }
        popover.querySelector('.btn-primary')?.addEventListener('click', saveFavoriteFromPopover);
        popover.querySelector('.btn-secondary')?.addEventListener('click', hideFavoritePopover);
        popover.querySelector('.btn-remove')?.addEventListener('click', removeFavoriteFromPopover);
        popover.querySelector('.popover-close')?.addEventListener('click', hideFavoritePopover);
    }

    function setupFavoritesDialog(): void {
        document.querySelector('#close-favorites')?.addEventListener('click', () => {
            const dialog = document.querySelector('#favorites-dialog');
            if (dialog instanceof HTMLDialogElement) {
                dialog.close();
            }
        });

        document.querySelector('.favorites-content')?.addEventListener('click', listInput.handleClick);

        setupPopoverHandlers();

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
        showFavoritePopover,
        hideFavoritePopover,
        updateFavoritesBadge,
        setupFavoritesDialog,
        openDialogForItem,
        renderFavoritesDialog: listInput.render,
        updateDealsBadge: updateDealsBadgeElement,
    };
}
