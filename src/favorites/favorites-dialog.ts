/**
 * The watchlist dialog: its list and the input on it. Loaded on demand
 * (ADR-021) by favorites-ui.ts, since the dialog only opens on a click.
 *
 * @module favorites/favorites-dialog
 */

import { openDialog } from '../dialogs/dialog-utilities.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import { enterEditMode, NEW_ITEM_INPUT_ID } from './favorites-list.js';
import { createFavoritesListInput } from './favorites-list-input.js';

/** What the dialog needs */
export interface FavoritesDialogDeps {
    readonly favoritesStore: FavoritesStore;
    /** Item names to suggest while typing an item to watch */
    readonly getItemNames: () => readonly string[];
    /** Called after the watchlist changed (badge and search refresh) */
    readonly onChange: () => void;
}

/** The opened dialog */
export interface FavoritesDialog {
    /** Open the dialog with an item scrolled to and edited (if watched) or pre-filled in the add row (if new) */
    readonly openForItem: (itemName: string) => void;
}

/**
 * Create the watchlist dialog and wire the input on its list
 * @param deps - Store, item names and change callback
 * @returns The dialog's opener
 */
export function createFavoritesDialog(deps: FavoritesDialogDeps): FavoritesDialog {
    const listInput = createFavoritesListInput(deps);
    document.querySelector('.favorites-content')?.addEventListener('click', listInput.handleClick);

    function openForItem(itemName: string): void {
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
            existingRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
            enterEditMode(existingRow);
            return;
        }
        const addInput = list.querySelector(`#${NEW_ITEM_INPUT_ID}`);
        if (addInput instanceof HTMLInputElement) {
            addInput.value = itemName;
            addInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
            addInput.focus();
            addInput.select();
        }
    }

    return { openForItem };
}
