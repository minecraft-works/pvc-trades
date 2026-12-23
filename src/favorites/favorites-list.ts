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

/** What the list shows besides the watchlist: the item being renamed, and what the add row holds */
export interface FavoritesListView {
    /** The watched item whose name is being edited, if any */
    readonly editing: string | undefined;
    /** Text typed in the add row, kept through redraws */
    readonly draft: string;
}

/**
 * Hide an element while a row is in the other state
 * @param hidden - Whether it is hidden
 * @returns The class to add
 */
function hiddenIf(hidden: boolean): string {
    return hidden ? HIDDEN_CLASS : '';
}

/**
 * A watched item's row, shown or with its name in a field to rename it
 * @param fav - Favorite item data
 * @param editing - Whether its name is being edited
 * @returns The row
 */
function favoriteRowTemplate(fav: FavoriteItem, editing: boolean): TemplateResult {
    // The ★ stops watching, as it does on the trade rows; the name is the row's main part, its alert and rename trail it
    return html`<div class="dialog-row favorites-item" data-item="${fav.itemName}">
        <button type="button" class="icon-button dialog-row-lead remove-favorite ${hiddenIf(editing)}" data-item="${fav.itemName}" title="Stop watching" aria-label="Stop watching ${fav.itemName}">★</button>
        <div class="dialog-row-main">
            <span class="dialog-row-title favorites-item-display favorites-item-name ${hiddenIf(editing)}">${fav.itemName}</span>
            <div class="favorites-item-edit ${hiddenIf(!editing)}">
                <input type="text" class="dialog-input favorites-item-name-input" .value=${fav.itemName} aria-label="Rename ${fav.itemName}" enterkeyhint="done">
            </div>
        </div>
        <div class="favorites-item-actions">
            ${alertToggleTemplate(fav)}
            <button type="button" class="icon-button edit-favorite ${hiddenIf(editing)}" data-item="${fav.itemName}" title="Rename" aria-label="Rename ${fav.itemName}">${extraIcon('pencil')}</button>
            <button type="button" class="icon-button save-favorite ${hiddenIf(!editing)}" data-item="${fav.itemName}" title="Save (Enter) · Esc: keep the name" aria-label="Save ${fav.itemName}">${extraIcon('check')}</button>
        </div>
    </div>`;
}

/**
 * The "add new item" row, at the top of the list
 * @param draft - What is typed in it
 * @returns The row
 */
function addRowTemplate(draft: string): TemplateResult {
    return html`<div class="favorites-item favorites-item-add">
        <div class="dialog-row-main favorites-name-field">
            <input type="text" class="dialog-input favorites-item-name-input" id="${NEW_ITEM_INPUT_ID}" .value=${draft} placeholder="Add an item to watch…" aria-label="Item to watch">
        </div>
        <button type="button" class="icon-button add-favorite-btn" title="Add to watchlist" aria-label="Add to watchlist">${icon('plus')}</button>
    </div>`;
}

/**
 * Render the favorites dialog list: the row that adds an item, then the watched items
 * @param favoritesStore - Store providing the current list of favorites to render
 * @param view - The row being renamed and the add row's text
 */
export function renderFavoritesList(favoritesStore: FavoritesStore, view: FavoritesListView): void {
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
    replaceContent(list, html`${addRowTemplate(view.draft)}${favorites.map(fav => favoriteRowTemplate(fav, fav.itemName === view.editing))}`);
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
