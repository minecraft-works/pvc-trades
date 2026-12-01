/**
 * Watchlist dialog list: a row per watched item (shown, or edited in place)
 * and the row that adds an item.
 *
 * @module favorites/favorites-list
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import type { FavoritesStore } from '../stores/favorites-store.js';
import type { FavoriteItem } from '../types.js';
import { alertToggleTemplate, targetFieldsTemplate, targetText } from './favorites-alert-fields.js';

/** CSS class for hiding elements */
const HIDDEN_CLASS = 'hidden';

/** CSS selector for item name input */
const ITEM_NAME_INPUT_SELECTOR = '.favorites-item-name-input';

/** ID of the add row's item name field */
export const NEW_ITEM_INPUT_ID = 'favorites-new-item-input';

/** Deviation thresholds a watched item can alert at, in percent */
const THRESHOLDS = ['-25', '-50', '-75', '-100'] as const;

/**
 * The threshold choices of a row
 * @param selected - Value of the chosen threshold; '' for any price
 * @returns The select's options
 */
function thresholdOptions(selected: string): TemplateResult {
    return html`
        <option value="" ?selected=${selected === ''}>Deal</option>
        ${THRESHOLDS.map(value => html`<option value="${value}" ?selected=${selected === value}>≤${value}%</option>`)}
    `;
}

/**
 * Create the element for a watched item's row
 * @param fav - Favorite item data
 * @param currencies - Currencies the item is sold for, for its target price
 * @returns A fully rendered HTMLDivElement for the favorites list
 */
function createFavoriteItemElement(fav: FavoriteItem, currencies: readonly string[]): HTMLDivElement {
    const item = document.createElement('div');
    item.className = 'favorites-item';
    item.dataset['item'] = fav.itemName;

    const thresholdValue = fav.maxDeviation === undefined ? '' : String(fav.maxDeviation);
    const thresholdText = fav.maxDeviation === undefined ? '' : `≤${fav.maxDeviation}%`;
    const target = targetText(fav);

    render(html`
        <div class="favorites-item-content">
            <div class="favorites-item-display">
                <span class="favorites-item-name">${fav.itemName}</span>
                ${thresholdText ? html`<span class="favorites-item-threshold">${thresholdText}</span>` : nothing}
                ${target ? html`<span class="favorites-item-target">${target}</span>` : nothing}
            </div>
            <div class="favorites-item-edit hidden">
                <input type="text" class="favorites-item-name-input" value="${fav.itemName}">
                <select class="favorites-threshold-select" title="Only show trades with deviation at or below this value">
                    ${thresholdOptions(thresholdValue)}
                </select>
                ${targetFieldsTemplate(fav, currencies)}
            </div>
        </div>
        <div class="favorites-item-actions">
            ${alertToggleTemplate(fav)}
            <button class="remove-favorite" data-item="${fav.itemName}" title="Remove">🗑️</button>
            <button class="save-favorite hidden" data-item="${fav.itemName}" title="Save">💾</button>
            <button class="edit-favorite" data-item="${fav.itemName}" title="Edit">✏️</button>
        </div>
    `, item);

    return item;
}

/**
 * Create the "add new item" row
 * @returns A new HTMLDivElement for adding favorites at the bottom of the list
 */
function createAddRow(): HTMLDivElement {
    const addRow = document.createElement('div');
    addRow.className = 'favorites-item favorites-item-add';
    render(html`
        <div class="favorites-item-content">
            <div class="favorites-name-field">
                <input type="text" class="favorites-item-name-input" id="${NEW_ITEM_INPUT_ID}" placeholder="Enter item name..." aria-label="Item to watch">
            </div>
            <select class="favorites-threshold-select" id="favorites-new-threshold-select" title="Only show trades with deviation at or below this value">
                ${thresholdOptions('')}
            </select>
        </div>
        <div class="favorites-item-actions">
            <button class="add-favorite-btn" title="Add to watchlist">💾</button>
        </div>
    `, addRow);
    return addRow;
}

/**
 * Render the favorites dialog list: the watched items, then the add row
 * @param favoritesStore - Store providing the current list of favorites to render
 * @param getCurrencies - Currencies an item is sold for, most offers first, for its target price
 */
export function renderFavoritesList(favoritesStore: FavoritesStore, getCurrencies: (itemName: string) => readonly string[]): void {
    const list = document.querySelector('.favorites-list');
    const empty = document.querySelector('.favorites-empty');

    if (!list || !empty) {
        return;
    }

    const favorites = favoritesStore.getAll();

    // Toggle empty state - but always show if we have the add row
    list.classList.remove(HIDDEN_CLASS);
    empty.classList.toggle(HIDDEN_CLASS, favorites.length > 0);

    list.replaceChildren(...favorites.map(fav => createFavoriteItemElement(fav, getCurrencies(fav.itemName))), createAddRow());
}

/**
 * Switch a watched item's row to editing its name and threshold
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
 * Read the item name and threshold a row was filled in with
 * @param itemRow - A watched item's row or the add row
 * @returns Item name as stored (trimmed, lower case; '' when empty) and threshold
 */
export function readFavoriteRow(itemRow: HTMLElement): { itemName: string; maxDeviation: number | undefined } {
    const input = itemRow.querySelector(ITEM_NAME_INPUT_SELECTOR);
    const itemName = input instanceof HTMLInputElement ? input.value.trim().toLowerCase() : '';
    const select = itemRow.querySelector('.favorites-threshold-select');
    const maxDeviation = select instanceof HTMLSelectElement && select.value ? Number.parseInt(select.value, 10) : undefined;
    return { itemName, maxDeviation };
}
