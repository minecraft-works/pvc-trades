/**
 * Watchlist dialog list: a row per watched item (shown, or edited in place)
 * and the row that adds an item.
 *
 * @module favorites/favorites-list
 */

import { html, type TemplateResult } from 'lit-html';

import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { replaceContent } from '../rendering/render.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { FavoriteItem } from './favorite-item.js';
import { alertToggleTemplate } from './favorites-alert-fields.js';

/** CSS class for hiding elements */
const HIDDEN_CLASS = 'hidden';

/** CSS selector for item name input */
const ITEM_NAME_INPUT_SELECTOR = '.favorites-item-name-input';

/** ID of the add row's item name field */
export const NEW_ITEM_INPUT_ID = 'favorites-new-item-input';

/**
 * A watched item's row
 * @param fav - Favorite item data
 * @returns The row
 */
function favoriteRowTemplate(fav: FavoriteItem): TemplateResult {
    // The ★ stops watching, as it does on the trade rows; the name is the row's main part, its alert and rename trail it
    return html`<div class="dialog-row favorites-item" data-item="${fav.itemName}">
        <button type="button" class="icon-button dialog-row-lead remove-favorite" data-item="${fav.itemName}" title="Stop watching" aria-label="Stop watching ${fav.itemName}">★</button>
        <div class="dialog-row-main">
            <span class="dialog-row-title favorites-item-display favorites-item-name">${fav.itemName}</span>
            <div class="favorites-item-edit hidden">
                <input type="text" class="dialog-input favorites-item-name-input" value="${fav.itemName}" aria-label="Rename ${fav.itemName}">
            </div>
        </div>
        <div class="favorites-item-actions">
            ${alertToggleTemplate(fav)}
            <button type="button" class="icon-button edit-favorite" data-item="${fav.itemName}" title="Rename" aria-label="Rename ${fav.itemName}">${extraIcon('pencil')}</button>
            <button type="button" class="icon-button save-favorite hidden" data-item="${fav.itemName}" title="Save" aria-label="Save ${fav.itemName}">${extraIcon('check')}</button>
        </div>
    </div>`;
}

/**
 * The "add new item" row, at the top of the list
 * @returns The row
 */
function addRowTemplate(): TemplateResult {
    return html`<div class="favorites-item favorites-item-add">
        <div class="dialog-row-main favorites-name-field">
            <input type="text" class="dialog-input favorites-item-name-input" id="${NEW_ITEM_INPUT_ID}" placeholder="Add an item to watch…" aria-label="Item to watch">
        </div>
        <button type="button" class="icon-button add-favorite-btn" title="Add to watchlist" aria-label="Add to watchlist">${icon('plus')}</button>
    </div>`;
}

/**
 * Render the favorites dialog list: the row that adds an item, then the watched items
 * @param favoritesStore - Store providing the current list of favorites to render
 */
export function renderFavoritesList(favoritesStore: FavoritesStore): void {
    const list = document.querySelector('.favorites-list');
    const empty = document.querySelector('.favorites-empty');

    if (!list || !empty) {
        return;
    }

    const favorites = favoritesStore.getAll();

    // Toggle empty state - but always show if we have the add row
    list.classList.remove(HIDDEN_CLASS);
    empty.classList.toggle(HIDDEN_CLASS, favorites.length > 0);

    // Redrawn whole on each change; replaceContent keeps the focus on the row's control
    replaceContent(list, html`${addRowTemplate()}${favorites.map(fav => favoriteRowTemplate(fav))}`);
}

/**
 * Switch a watched item's row to editing its name
 * @param itemRow - The favorites row element to switch into edit mode
 */
export function enterEditMode(itemRow: HTMLElement): void {
    // Show edit controls, hide display controls
    itemRow.querySelector('.favorites-item-display')?.classList.add(HIDDEN_CLASS);
    itemRow.querySelector('.favorites-item-edit')?.classList.remove(HIDDEN_CLASS);

    // Switch edit to save button, hide delete
    itemRow.querySelector('.edit-favorite')?.classList.add(HIDDEN_CLASS);
    itemRow.querySelector('.save-favorite')?.classList.remove(HIDDEN_CLASS);
    itemRow.querySelector('.remove-favorite')?.classList.add(HIDDEN_CLASS);

    // Focus the input
    const input = itemRow.querySelector(ITEM_NAME_INPUT_SELECTOR);
    if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
    }
}

/**
 * Read the item name a row was filled in with
 * @param itemRow - A watched item's row or the add row
 * @returns Item name as stored (trimmed, lower case; '' when empty)
 */
export function readFavoriteRow(itemRow: HTMLElement): string {
    const input = itemRow.querySelector(ITEM_NAME_INPUT_SELECTOR);
    return input instanceof HTMLInputElement ? input.value.trim().toLowerCase() : '';
}
