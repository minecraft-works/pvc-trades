/**
 * Selectors and per-scenario state shared by the favorites step files.
 */
import type { Page } from '@playwright/test';

export const TRADE_ROW_SELECTOR = '.trade-row';
export const FAVORITE_STAR_SELECTOR = '.favorite-star';
export const FAVORITES_DIALOG_SELECTOR = '#favorites-dialog';
export const FILTER_FAVORITES_BTN_SELECTOR = '.fav-col-header';  // Header star for filter
export const ADD_TO_WATCHLIST_SELECTOR = '#add-to-watchlist';    // Star in search input
export const CLOSE_FAVORITES_SELECTOR = '#close-favorites';
export const FAVORITES_BADGE_SELECTOR = '.favorites-badge';

// Dialog element selectors
export const FAVORITES_ITEM_SELECTOR = '.favorites-item';
export const FAVORITES_ADD_ROW_SELECTOR = '.favorites-item-add';
export const ADD_INPUT_SELECTOR = '#favorites-new-item-input';
/** Visible item-name suggestions under the add input */
export const ADD_SUGGESTIONS_SELECTOR = '#favorites-new-item-input-suggestions:not(.hidden) [role="option"]';
export const ADD_DROPDOWN_SELECTOR = '#favorites-new-threshold-select';
export const ADD_SAVE_BTN_SELECTOR = '.add-favorite-btn';
export const EDIT_INPUT_SELECTOR = '.favorites-item-name-input';
export const EDIT_DROPDOWN_SELECTOR = '.favorites-threshold-select';
export const EDIT_BTN_SELECTOR = '.edit-favorite';
export const SAVE_BTN_SELECTOR = '.save-favorite';
export const DELETE_BTN_SELECTOR = '.remove-favorite';
export const ITEM_DISPLAY_SELECTOR = '.favorites-item-display';
export const ITEM_EDIT_SELECTOR = '.favorites-item-edit';
export const THRESHOLD_DISPLAY_SELECTOR = '.favorites-item-threshold';

/** Item name a scenario last starred or typed, to check it shows up later */
const rememberedItemNames = new WeakMap<Page, string>();

/**
 * Remember the item name a scenario acted on.
 * @param page
 * @param itemName
 */
export function rememberItemName(page: Page, itemName: string): void {
    rememberedItemNames.set(page, itemName);
}

/**
 * The item name a scenario last acted on ('' if none).
 * @param page
 */
export function rememberedItemName(page: Page): string {
    return rememberedItemNames.get(page) ?? '';
}
