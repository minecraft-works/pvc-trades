/**
 * The watchlist dialog: its list and the input on it, and the price alerts
 * of the watched items (ADR-030). Loaded on demand (ADR-021) by
 * favorites-ui.ts: on a click, or after the first data load (prefetch and
 * alert check).
 *
 * @module favorites/favorites-dialog
 */

import { openDialog } from '../dialogs/dialog-utilities.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { AlertDataSource } from './alert-notifier.js';
import { createAlertTrigger } from './alert-trigger.js';
import { enterEditMode, NEW_ITEM_INPUT_ID } from './favorites-list.js';
import { createFavoritesListInput } from './favorites-list-input.js';

/** What the dialog needs */
export interface FavoritesDialogDeps {
    readonly favoritesStore: FavoritesStore;
    /** Item names to suggest while typing an item to watch */
    readonly getItemNames: () => readonly string[];
    /** Called after the watchlist changed (badge and search refresh) */
    readonly onChange: () => void;
    /** Trades and prices the price alerts check, and the refresh they keep going while hidden */
    readonly dataLoader: AlertDataSource;
}

/** The opened dialog */
export interface FavoritesDialog {
    /** Open the dialog with an item scrolled to and edited (if watched) or pre-filled in the add row (if new) */
    readonly openForItem: (itemName: string) => void;
    /** Check the price alerts, e.g. after the shop data changed */
    readonly checkAlerts: () => void;
}

/**
 * Create the watchlist dialog and wire the input on its list
 * @param deps - Store, item names, shop data and change callback
 * @returns The dialog's opener and alert check
 */
export function createFavoritesDialog(deps: FavoritesDialogDeps): FavoritesDialog {
    const alerts = createAlertTrigger({
        favoritesStore: deps.favoritesStore,
        dataLoader: deps.dataLoader,
        openWatchlist: () => { openForItem(''); },
    });
    const listInput = createFavoritesListInput({
        ...deps,
        getTrades: () => deps.dataLoader.getAllTrades(),
        onAlertSettingsChange: alerts.check,
    });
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

    return { openForItem, checkAlerts: alerts.check };
}
