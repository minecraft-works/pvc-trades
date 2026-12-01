/**
 * Input on the watchlist dialog's list: remove, edit and save a watched
 * item, and add one from the add row (with item-name suggestions).
 *
 * @module favorites/favorites-list-input
 */

import { createAutocomplete } from '../quick-search/autocomplete.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { Trade } from '../types.js';
import { readTargetFields, renderAlertsBar } from './favorites-alert-fields.js';
import { enterEditMode, NEW_ITEM_INPUT_ID, readFavoriteRow, renderFavoritesList } from './favorites-list.js';
import { collectAlertCurrencies, isAlerting } from './price-alerts.js';

/** What the list input needs */
export interface FavoritesListInputDeps {
    readonly favoritesStore: FavoritesStore;
    /** Item names to suggest while typing an item to watch */
    readonly getItemNames: () => readonly string[];
    /** Called after the watchlist changed (badge and search refresh) */
    readonly onChange: () => void;
    /** All trades, for the currencies an item's target price can be in */
    readonly getTrades: () => readonly Trade[];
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
 * Create the list's rendering and input handling
 * @param deps - Store, item names and change callback
 * @returns Render and click handlers
 */
export function createFavoritesListInput(deps: FavoritesListInputDeps): FavoritesListInput {
    const { favoritesStore } = deps;

    function render(): void {
        renderFavoritesList(favoritesStore, itemName => collectAlertCurrencies(deps.getTrades(), itemName));
        setupAddRowAutocomplete();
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
     * Item-name suggestions for the add row (rebuilt with the list); Enter
     * adds the item unless it picks a suggestion
     */
    function setupAddRowAutocomplete(): void {
        const input = document.querySelector(`#${NEW_ITEM_INPUT_ID}`);
        const row = input?.closest('.favorites-item');
        if (!(input instanceof HTMLInputElement) || !(row instanceof HTMLElement)) { return; }
        const autocomplete = createAutocomplete(input, deps.getItemNames);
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
                addFromRow(row);
            }
        });
        // The add row is the last one in a scrolling list: keep its suggestions in view
        input.addEventListener('input', () => {
            input.parentElement?.querySelector('.search-suggestions:not(.hidden)')?.scrollIntoView({ block: 'nearest' });
        });
    }

    /**
     * Save inline edits for a favorites row
     * @param itemRow - The favorites row element containing the renamed item and threshold inputs
     */
    function saveEdit(itemRow: HTMLElement): void {
        const originalName = itemRow.dataset['item'];
        if (!originalName) { return; }
        const { itemName, maxDeviation } = readFavoriteRow(itemRow);
        const targetFields = readTargetFields(itemRow);
        if (!itemName || !targetFields.valid) { return; }
        const previous = favoritesStore.get(originalName);

        // Remove old and add new (handles rename)
        if (itemName !== originalName) {
            favoritesStore.remove(originalName);
        }
        favoritesStore.add(itemName, maxDeviation);
        const { target } = targetFields;
        // A new target price is what the user wants alerts for; otherwise the toggle stays as it was
        // Without a target price or threshold there is nothing to alert on, so the alert goes off
        const isNewTarget = target !== undefined && previous?.targetPrice === undefined;
        const canAlert = target !== undefined || maxDeviation !== undefined;
        favoritesStore.update(itemName, { targetPrice: target, alert: canAlert && (isNewTarget || previous?.alert === true) });
        afterChange();
    }

    /**
     * Turn a watched item's price alert on or off
     * @param itemName - The watched item
     */
    function toggleAlert(itemName: string): void {
        favoritesStore.update(itemName, { alert: favoritesStore.get(itemName)?.alert !== true });
        afterChange();
        document.querySelector<HTMLElement>(`.alert-favorite[data-item="${CSS.escape(itemName)}"]`)?.focus();
    }

    /**
     * Add new item from the inline add row
     * @param itemRow - The add-row element containing the new item name and threshold inputs
     */
    function addFromRow(itemRow: HTMLElement): void {
        const { itemName, maxDeviation } = readFavoriteRow(itemRow);
        if (!itemName) { return; }
        favoritesStore.add(itemName, maxDeviation);
        afterChange();
    }

    function handleClick(event: Event): void {
        if (!(event.target instanceof HTMLElement)) { return; }
        const target = event.target;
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
