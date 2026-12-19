/**
 * Search and results: the search/sort handler, the trade renderer, and the
 * Buying/Paying fields with their keyboard accelerators.
 *
 * @module app/search-setup
 */

import { CSS_CLASSES } from '../constants/selectors.js';
import { mapArtMarks } from '../map-art/map-art-marks.js';
import type { Autocomplete } from '../quick-search/autocomplete.js';
import type { TradeRendererHandler } from '../rendering/index.js';
import { createTradeRendererHandler } from '../rendering/index.js';
import { splitExclusions } from '../search/exclusion.js';
import type { SearchSortHandler } from '../search/index.js';
import { createSearchSortHandler, updateClearButtonVisibility } from '../search/index.js';
import { searchScopeStore } from '../stores/index.js';
import type { App } from './app.js';
import { BULK_SEARCH_GIVE_ID, BULK_SEARCH_WANT_ID, CLEAR_SEARCH_GIVE_ID, CLEAR_SEARCH_WANT_ID, focusSearchField, getElement, getInputValue, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { isHiddenTrade } from './hidden-shops-setup.js';
import { describeDistanceOrigin, getDistanceOrigin } from './nearby-setup.js';

/**
 * Create the search/sort handler (before modules that depend on it)
 * @param app - The app's handlers
 * @returns The search/sort handler
 */
export function createSearch(app: App): SearchSortHandler {
    return createSearchSortHandler({
        getInputValue,
        getElement,
        getDistanceOrigin,
        getAllTrades: () => app.dataLoader.getAllTrades(),
        getDeviation: () => app.dataLoader.getDeviation(),
        getNewTradeKeys: () => app.dataLoader.newTrades.get(),
        renderResults: (...arguments_) => app.renderer.renderResults(...arguments_),
        updateSortArrows: () => app.renderer.updateSortArrows(),
        isFilterCartOnly: () => app.renderer.isFilterCartOnly(),
        getScope: () => searchScopeStore.get(),
        clearLenses: () => { searchScopeStore.clearItemScopes(); },
        clearPriceChange: () => { searchScopeStore.setPriceChange(undefined); },
        showHiddenShops: () => { app.quickSearch.showHiddenShops(); },
        isHiddenShop: isHiddenTrade,
        sellsPicture: (trade, key) => mapArtMarks.sells(trade, key),
        onSearched: (resultCount) => {
            updateBulkButtons(resultCount);
            app.quickSearch.searched(resultCount);
            app.views.searched();
        },
    });
}

/**
 * The search fields' bulk buttons (ADR-041): shown while a field's text
 * has results, and named after it (the title is their accessible name).
 * Which items the results show is only worked out on a click
 * (app/bulk-trade-dialog.ts), so typing stays cheap.
 * @param resultCount - Results of the search
 */
function updateBulkButtons(resultCount: number): void {
    for (const [inputId, buttonId, verb] of [[SEARCH_WANT_ID, BULK_SEARCH_WANT_ID, 'Buy'], [SEARCH_GIVE_ID, BULK_SEARCH_GIVE_ID, 'Sell']] as const) {
        const text = splitExclusions(getElement<HTMLInputElement>(inputId).value).include.replaceAll('"', '');
        const button = getElement(buttonId);
        button.classList.toggle('hidden', text === '' || resultCount === 0);
        if (text) { button.title = `${verb} a bulk amount of ${text}`; }
    }
}

/**
 * Create the trade renderer
 * @param app - The app's handlers
 * @returns The trade renderer
 */
export function createRenderer(app: App): TradeRendererHandler {
    return createTradeRendererHandler({
        getDistanceOrigin,
        describeDistanceOrigin,
        getDeviation: () => app.dataLoader.getDeviation(),
        getActiveSorts: () => app.search.getActiveSorts(),
        getNewTradeKeys: () => app.dataLoader.newTrades.get(),
        getTrendWindow: () => searchScopeStore.get().priceChange?.window ?? '1h',
        search: () => app.search.search(),
        sortByColumn: (col) => app.search.sortByColumn(col),
        toggleFavorite: (name) => { app.favoritesUI.toggleFavorite(name); },
        itemSearch: {
            has: (side, name) => app.quickSearch.hasItemTrades(side, name),
            run: (side, name) => { app.quickSearch.searchItem(side, name); },
        },
    });
}

/**
 * Keyboard accelerators inside a search field for fast probing:
 * the suggestion list gets first pick, then Esc clears the field, ↓ jumps
 * into the results, and Tab in Buying goes straight to Paying (skipping the
 * clear/watchlist/swap buttons).
 * @param app - The app's handlers
 * @param event - Keydown event from the search field
 * @param input - The search field
 * @param clearButtonId - ID of the field's clear button
 * @param autocomplete - The field's suggestion list
 */
function handleSearchFieldKeydown(app: App, event: KeyboardEvent, input: HTMLInputElement, clearButtonId: string, autocomplete: Autocomplete): void {
    if (event.isComposing || autocomplete.handleKeydown(event)) { return; }

    if (event.key === 'Escape' && input.value) {
        event.preventDefault();
        app.search.clearSearchInput(input.id, clearButtonId);
        return;
    }
    if (event.key === 'ArrowDown') {
        const firstRow = document.querySelector<HTMLElement>(`#results .${CSS_CLASSES.TRADE_ROW}`);
        if (!firstRow) { return; }
        event.preventDefault();
        firstRow.focus();
        return;
    }
    const tabTarget = getSearchFieldTabTarget(event, input);
    if (tabTarget) {
        event.preventDefault();
        focusSearchField(getElement<HTMLInputElement>(tabTarget));
    }
}

/**
 * Tab in Buying goes to Paying and Shift+Tab in Paying back to Buying,
 * past the ☆ and ⇄ buttons between them
 * @param event - Keydown in a search field
 * @param input - The search field
 * @returns Id of the field to focus, or undefined for normal tabbing
 */
function getSearchFieldTabTarget(event: KeyboardEvent, input: HTMLInputElement): string | undefined {
    if (event.key !== 'Tab') { return undefined; }
    if (!event.shiftKey && input.id === SEARCH_WANT_ID) { return SEARCH_GIVE_ID; }
    if (event.shiftKey && input.id === SEARCH_GIVE_ID) { return SEARCH_WANT_ID; }
    return undefined;
}

/**
 * Wire up search input fields, clear buttons, and swap button
 * @param app - The app's handlers
 */
export function setupSearchInputs(app: App): void {
    const wantInput = getElement<HTMLInputElement>(SEARCH_WANT_ID);
    const giveInput = getElement<HTMLInputElement>(SEARCH_GIVE_ID);

    wantInput.addEventListener('input', () => {
        updateClearButtonVisibility(wantInput, CLEAR_SEARCH_WANT_ID);
        app.search.debouncedSearch();
    });
    giveInput.addEventListener('input', () => {
        updateClearButtonVisibility(giveInput, CLEAR_SEARCH_GIVE_ID);
        app.search.debouncedSearch();
    });
    wantInput.addEventListener('keydown', (event) => { handleSearchFieldKeydown(app, event, wantInput, CLEAR_SEARCH_WANT_ID, app.quickSearch.getAutocomplete('want')); });
    giveInput.addEventListener('keydown', (event) => { handleSearchFieldKeydown(app, event, giveInput, CLEAR_SEARCH_GIVE_ID, app.quickSearch.getAutocomplete('give')); });
    getElement(CLEAR_SEARCH_WANT_ID).addEventListener('click', () => {
        app.search.clearSearchInput(SEARCH_WANT_ID, CLEAR_SEARCH_WANT_ID);
    });
    getElement(CLEAR_SEARCH_GIVE_ID).addEventListener('click', () => {
        app.search.clearSearchInput(SEARCH_GIVE_ID, CLEAR_SEARCH_GIVE_ID);
    });
    getElement(BULK_SEARCH_WANT_ID).addEventListener('click', () => { app.bulk.openFromSearch('buy'); });
    getElement(BULK_SEARCH_GIVE_ID).addEventListener('click', () => { app.bulk.openFromSearch('pay'); });
    getElement('swap-search').addEventListener('click', swapSearchFields);
    // Pressing a button in a field leaves the focus where it is, so the field in
    // use (wider on phones) doesn't resize under the pointer before the click lands
    for (const button of document.querySelectorAll('.search-input-wrapper > button')) {
        button.addEventListener('mousedown', (event) => { event.preventDefault(); });
    }
}

/** Swap the Buying and Paying search terms and lenses, and re-run the search */
export function swapSearchFields(): void {
    const wantInput = getElement<HTMLInputElement>(SEARCH_WANT_ID);
    const giveInput = getElement<HTMLInputElement>(SEARCH_GIVE_ID);
    const wantValue = wantInput.value;
    wantInput.value = giveInput.value;
    giveInput.value = wantValue;
    updateClearButtonVisibility(wantInput, CLEAR_SEARCH_WANT_ID);
    updateClearButtonVisibility(giveInput, CLEAR_SEARCH_GIVE_ID);
    // Re-runs the search through the scope listener
    searchScopeStore.swapLenses();
}
