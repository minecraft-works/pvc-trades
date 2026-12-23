/**
 * Watchlist dialog list: a row per watched item (shown, or edited in place)
 * and the row that adds an item.
 *
 * @module favorites/favorites-list
 */

import { html, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';

import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import type { FavoritesStore } from '../stores/favorites-store.js';
import type { FavoriteItem } from './favorite-item.js';
import { alertToggleTemplate } from './favorites-alert-fields.js';

/** CSS class for hiding elements */
const HIDDEN_CLASS = 'hidden';

/** CSS selector for item name input */
const ITEM_NAME_INPUT_SELECTOR = '.favorites-item-name-input';

/** ID of the add row's item name field */
export const NEW_ITEM_INPUT_ID = 'favorites-new-item-input';

/** What the add row's field does: the list is kept between redraws (drawn in place), so its handlers are in the template, never added to the field per drawing */
export interface AddRowHandlers {
    /** Typing: keeps the text */
    readonly input: (event: Event) => void;
    /** Enter adds the item unless it picks a suggestion; Esc closes the suggestions first */
    readonly keydown: (event: KeyboardEvent) => void;
    /** Gives the field its item-name suggestions as it first takes the focus (once per field) */
    readonly attach: (event: Event) => void;
}

/** What the list shows besides the watchlist: the item being renamed, and what the add row holds */
export interface FavoritesListView {
    /** The watched item whose name is being edited, if any, and the name typed for it so far */
    readonly editing: { readonly name: string; readonly text: string } | undefined;
    /** Text typed in the add row, kept through redraws */
    readonly draft: string;
    /** Keeps what is typed in the rename field, so a redraw draws it again */
    readonly onRenameInput: (text: string) => void;
    /** The add row's field */
    readonly addRow: AddRowHandlers;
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
 * The text typed into a field, from its input event
 * @param event - The input event
 * @returns The field's text
 */
function typedText(event: Event): string {
    return event.target instanceof HTMLInputElement ? event.target.value : '';
}

/**
 * A watched item's row, shown or with its name in a field to rename it
 * @param fav - Favorite item data
 * @param view - The row being renamed (its name typed so far) and where typing goes
 * @returns The row
 */
function favoriteRowTemplate(fav: FavoriteItem, view: FavoritesListView): TemplateResult {
    const renaming = view.editing?.name === fav.itemName ? view.editing : undefined;
    const editing = renaming !== undefined;
    // The ★ stops watching, as it does on the trade rows; the name is the row's main part, its alert and rename trail it
    return html`<div class="dialog-row favorites-item" data-item="${fav.itemName}">
        <button type="button" class="icon-button dialog-row-lead remove-favorite ${hiddenIf(editing)}" data-item="${fav.itemName}" title="Stop watching" aria-label="Stop watching ${fav.itemName}">★</button>
        <div class="dialog-row-main">
            <span class="dialog-row-title favorites-item-display favorites-item-name ${hiddenIf(editing)}">${fav.itemName}</span>
            <div class="favorites-item-edit ${hiddenIf(!editing)}">
                <input type="text" class="dialog-input favorites-item-name-input" .value=${live(renaming?.text ?? fav.itemName)} @input=${(event: Event) => { if (editing) { view.onRenameInput(typedText(event)); } }} aria-label="Rename ${fav.itemName}" enterkeyhint="done">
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
 * @param handlers - What its field does
 * @returns The row
 */
function addRowTemplate(draft: string, handlers: AddRowHandlers): TemplateResult {
    return html`<div class="favorites-item favorites-item-add">
        <div class="dialog-row-main favorites-name-field">
            <input type="text" class="dialog-input favorites-item-name-input" id="${NEW_ITEM_INPUT_ID}" .value=${live(draft)} placeholder="Add an item to watch…" aria-label="Item to watch" @input=${handlers.input} @keydown=${handlers.keydown} @focus=${handlers.attach}>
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
    const list = document.querySelector<HTMLElement>('.favorites-list');
    const empty = document.querySelector('.favorites-empty');

    if (!list || !empty) {
        return;
    }

    const favorites = favoritesStore.getAll();

    // Toggle empty state - but always show if we have the add row
    list.classList.remove(HIDDEN_CLASS);
    empty.classList.toggle(HIDDEN_CLASS, favorites.length > 0);

    // Drawn in place (ADR-066 §1): the fields stay the same elements, their caret and selection with them
    renderTemplate(html`${addRowTemplate(view.draft, view.addRow)}${favorites.map(fav => favoriteRowTemplate(fav, view))}`, list);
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
