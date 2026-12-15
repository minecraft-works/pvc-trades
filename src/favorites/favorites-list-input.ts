/**
 * Input on the watchlist dialog's list: remove, edit and save a watched
 * item, and add one from the add row (with item-name suggestions).
 *
 * @module favorites/favorites-list-input
 */

import { createAutocomplete } from '../quick-search/autocomplete.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import { renderAlertsBar } from './favorites-alert-fields.js';
import { enterEditMode, NEW_ITEM_INPUT_ID, readFavoriteRow, renderFavoritesList } from './favorites-list.js';
import { isAlerting } from './price-alerts.js';

/** What the list input needs */
export interface FavoritesListInputDeps {
    readonly favoritesStore: FavoritesStore;
    /** Item names to suggest while typing an item to watch */
    readonly getItemNames: () => readonly string[];
    /** Called after the watchlist changed (badge and search refresh) */
    readonly onChange: () => void;
    /** Called after system notifications for price alerts were turned on or off */
    readonly onAlertSettingsChange: () => void;
}

/** Rendering and input of the list */
export interface FavoritesListInput {
    /** Render the list and wire the add row's suggestions */
    readonly render: () => void;
    /** Click delegation for the dialog's content */
    readonly handleClick: (event: Event) => void;
}

/**
 * Item-name suggestions for the add row (rebuilt with the list); Enter
 * adds the item unless it picks a suggestion
 * @param getItemNames - Item names to suggest
 * @param add - Adds the item of the add row
 */
function wireAddRow(getItemNames: () => readonly string[], add: (row: HTMLElement) => void): void {
    const input = document.querySelector(`#${NEW_ITEM_INPUT_ID}`);
    const row = input?.closest('.favorites-item');
    if (!(input instanceof HTMLInputElement) || !(row instanceof HTMLElement)) { return; }
    const autocomplete = createAutocomplete(input, getItemNames);
    input.addEventListener('keydown', (event) => {
        // Esc with suggestions open closes just them, not the dialog
        if (event.key === 'Escape' && input.getAttribute('aria-expanded') === 'true') {
            event.preventDefault();
            autocomplete.close();
            return;
        }
        if (autocomplete.handleKeydown(event)) { return; }
        if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            add(row);
        }
    });
    // The add row is the last one in a scrolling list: keep its suggestions in view
    input.addEventListener('input', () => {
        input.parentElement?.querySelector('.search-suggestions:not(.hidden)')?.scrollIntoView({ block: 'nearest' });
    });
}

/**
 * Save a renamed favorites row; the alert setting moves with it
 * @param favoritesStore - The watchlist
 * @param itemRow - The favorites row element containing the renamed item
 * @returns False when the row has no item (nothing saved)
 */
function saveRenamed(favoritesStore: FavoritesStore, itemRow: HTMLElement): boolean {
    const originalName = itemRow.dataset['item'];
    if (!originalName) { return false; }
    const itemName = readFavoriteRow(itemRow);
    if (!itemName) { return false; }
    if (itemName !== originalName) {
        const alert = favoritesStore.get(originalName)?.alert;
        favoritesStore.remove(originalName);
        favoritesStore.add(itemName);
        if (alert !== undefined) { favoritesStore.update(itemName, { alert }); }
    }
    return true;
}

/**
 * Create the list's rendering and input handling
 * @param deps - Store, item names and change callback
 * @returns Render and click handlers
 */
export function createFavoritesListInput(deps: FavoritesListInputDeps): FavoritesListInput {
    const { favoritesStore } = deps;

    function render(): void {
        renderFavoritesList(favoritesStore);
        wireAddRow(deps.getItemNames, addFromRow);
        const alertsBar = document.querySelector('#favorites-alerts-bar');
        if (alertsBar instanceof HTMLElement) {
            renderAlertsBar(alertsBar, {
                hasAlerts: () => favoritesStore.getAll().some(fav => isAlerting(fav)),
                onChange: deps.onAlertSettingsChange,
            });
        }
    }

    function afterChange(): void {
        render();
        deps.onChange();
    }

    /**
     * Turn a watched item's drop alert on or off
     * @param itemName - The watched item
     */
    function toggleAlert(itemName: string): void {
        const favorite = favoritesStore.get(itemName);
        if (!favorite) { return; }
        favoritesStore.update(itemName, { alert: !isAlerting(favorite) });
        afterChange();
        document.querySelector<HTMLElement>(`.alert-favorite[data-item="${CSS.escape(itemName)}"]`)?.focus();
    }

    /**
     * Add new item from the inline add row
     * @param itemRow - The add-row element containing the new item name
     */
    function addFromRow(itemRow: HTMLElement): void {
        const itemName = readFavoriteRow(itemRow);
        if (!itemName) { return; }
        favoritesStore.add(itemName);
        afterChange();
    }

    function saveEdit(itemRow: HTMLElement): void {
        if (saveRenamed(favoritesStore, itemRow)) { afterChange(); }
    }

    function handleClick(event: Event): void {
        // The button, also when the click landed on its icon
        if (!(event.target instanceof Element)) { return; }
        const target = event.target.closest<HTMLElement>('button');
        if (!target) { return; }
        const itemRow = target.closest('.favorites-item');
        const itemName = target.dataset['item'];

        if (target.classList.contains('remove-favorite') && itemName) {
            favoritesStore.remove(itemName);
            afterChange();
        }
        if (target.classList.contains('alert-favorite') && itemName) {
            toggleAlert(itemName);
        }

        if (!(itemRow instanceof HTMLElement)) { return; }
        if (target.classList.contains('edit-favorite') && itemName) {
            enterEditMode(itemRow);
        }
        if (target.classList.contains('save-favorite')) {
            saveEdit(itemRow);
        }
        if (target.classList.contains('add-favorite-btn')) {
            addFromRow(itemRow);
        }
    }

    return { render, handleClick };
}
