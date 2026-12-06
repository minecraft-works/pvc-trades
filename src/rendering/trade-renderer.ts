/**
 * Trade table: header, result rows (virtual scrolling) and row selection.
 *
 * Uses a factory pattern: call {@link createTradeRendererHandler} with
 * dependencies from the host module (main.ts) to get a handler object.
 * The header lives in table-header.ts, the row cells in trade-cells.ts and
 * the deal and watchlist state of a row in trade-row-status.ts.
 *
 * @module rendering/trade-renderer
 */

import { html, render, type TemplateResult } from 'lit-html';

import { CSS_CLASSES } from '../constants.js';
import type { DeviationResult } from '../search/index.js';
import { distanceFrom, type DistanceOrigin, SPAWN_ORIGIN } from '../search/nearby.js';
import { cartStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';
import type {
    EmptyResultsHint,
    FilterResult,
    PriceWindow,
    SortColumn,
    SortDirection,
    Trade,
} from '../types.js';
import { createAddToCartHandler, createRemoveFromCartHandler, flashRowButton } from './cart-button.js';
import { getElement } from './dom.js';
import { replaceContent } from './render.js';
import { createTableHeader } from './table-header.js';
import { buildTradeRowTemplate } from './trade-cells.js';
import { createTradeContextMenu, type TradeContextMenu } from './trade-context-menu.js';
import type { ContextMenuActions, ItemSearch } from './trade-context-menu-view.js';
import { getDealDisplay, getFavoriteInfo, getRowTrend } from './trade-row-status.js';
import { TradeSelection } from './trade-selection.js';
import { createVirtualList, type VirtualList } from './virtual-list.js';

/**
 * Dependencies injected from the host module.
 */
export interface TradeRendererDeps {
    /** Return current deviation calculator */
    getDeviation: () => (t: Trade) => DeviationResult | undefined;
    /** Return current active sort columns */
    getActiveSorts: () => ReadonlyMap<SortColumn, SortDirection>;
    /** Return set of new trade keys for highlighting */
    getNewTradeKeys: () => ReadonlySet<string>;
    /** The window the row arrows show: the last hour, or the price change filter's while it is on */
    getTrendWindow: () => PriceWindow;
    /** Where the Dist column measures from */
    getDistanceOrigin: () => DistanceOrigin;
    /** The Dist header's tooltip for that origin; undefined for its own (spawn) */
    describeDistanceOrigin: () => string | undefined;
    /** Trigger a search refresh */
    search: () => void;
    /** Sort by a column (handles toggle logic) */
    sortByColumn: (col: SortColumn) => void;
    /** Watch the item, or stop watching it */
    toggleFavorite: (itemName: string) => void;
    /** Search one item of a trade by its exact name, as what to buy or what to pay with */
    itemSearch: ItemSearch;
    /** Open the bulk buy planner for the item a trade sells (ADR-041) */
    buyInBulk: ContextMenuActions['buyInBulk'];
}

/**
 * Public API returned by the factory.
 */
export interface TradeRendererHandler {
    /** Render the table header with sort arrows and filter toggles */
    renderHeader: () => void;
    /** Render trade results using virtual scrolling */
    renderResults: (results: readonly FilterResult[], wantRegex: RegExp | undefined, giveRegex: RegExp | undefined, emptyHint?: EmptyResultsHint) => void;
    /** Update sort arrow indicators in the header */
    updateSortArrows: () => void;
    /** Whether the "cart only" filter is active */
    isFilterCartOnly: () => boolean;
    /** The results shown now, in their order */
    getResults: () => readonly FilterResult[];
    /**
     * Change which rows are selected. "toggle" flips `row` (Ctrl/Cmd+click);
     * "range" selects from the anchor to `row` (Shift+click or Shift+arrow),
     * starting at `from` when nothing anchors the range yet.
     */
    selectRow: (row: HTMLElement, mode: 'toggle' | 'range', from?: HTMLElement) => void;
    /** Select every trade in the results */
    selectAll: () => void;
    /** Deselect everything; returns whether anything was selected */
    clearSelection: () => boolean;
    /** Render the visible rows again with the current results, e.g. when the trend arrows arrived */
    refreshRows: () => void;
}

/**
 * Show whether a trade row is selected
 * @param row - Trade row element
 * @param selected - Whether the row is part of the selection
 */
function setRowSelected(row: HTMLElement, selected: boolean): void {
    row.classList.toggle('selected', selected);
    row.setAttribute('aria-selected', String(selected));
}

/**
 * The "no trades found" message
 * @param emptyHint - Why nothing was found and how to widen the search, if known
 * @returns The message row
 */
function noResultsTemplate(emptyHint: EmptyResultsHint | undefined): TemplateResult {
    const action = emptyHint?.action;
    const button = action && html` · <button type="button" class="no-results-action" @click=${action.run}>${action.label}</button>`;
    const hint = emptyHint
        ? html`<p class="no-results-hint">${emptyHint.message}${button}</p>`
        : html`<p>Try a different search term</p>`;
    return html`<div class="no-results" role="row"><div role="gridcell"><h2>No trades found</h2>${hint}</div></div>`;
}

/**
 * Create a trade renderer handler with injected dependencies.
 *
 * Manages filter state (cart-only), virtual scrolling, row selection
 * and regex highlighting as internal closure state.
 * @param deps - Injected dependencies for the handler
 * @returns Trade renderer handler bound to the provided dependencies
 */
export function createTradeRendererHandler(deps: TradeRendererDeps): TradeRendererHandler {
    // Internal filter and rendering state
    let filterCartOnly = false;
    let virtualList: VirtualList<FilterResult> | undefined;
    let currentWantRegex: RegExp | undefined;
    let currentGiveRegex: RegExp | undefined;
    let contextMenu: TradeContextMenu | undefined;
    const selection = new TradeSelection();
    let currentResults: readonly FilterResult[] = [];
    let keyedResults: readonly { key: string; result: FilterResult }[] | undefined;
    /** Where the rows of the current results measure their distance from */
    let distanceOrigin: DistanceOrigin = SPAWN_ORIGIN;

    const header = createTableHeader({
        getActiveSorts: deps.getActiveSorts,
        sortByColumn: deps.sortByColumn,
        search: deps.search,
        toggleCartOnly: () => {
            filterCartOnly = !filterCartOnly;
            return filterCartOnly;
        },
    });

    /**
     * Results with their trade keys, computed on first use after each render
     * @returns Every result in display order
     */
    function getKeyedResults(): readonly { key: string; result: FilterResult }[] {
        keyedResults ??= currentResults.map(result => ({ key: getTradeKey(result.trade), result }));
        return keyedResults;
    }

    function getSelectedResults(): FilterResult[] {
        return getKeyedResults().filter(({ key }) => selection.has(key)).map(({ result }) => result);
    }

    function syncSelection(): void {
        for (const row of document.querySelectorAll<HTMLElement>(`#results .${CSS_CLASSES.TRADE_ROW}`)) {
            setRowSelected(row, selection.has(row.dataset['tradeKey'] ?? ''));
        }
    }

    function selectRow(row: HTMLElement, mode: 'toggle' | 'range', from?: HTMLElement): void {
        const key = row.dataset['tradeKey'];
        if (!key) { return; }
        if (mode === 'toggle') {
            selection.toggle(key);
        } else {
            selection.selectRange(getKeyedResults().map(entry => entry.key), key, from?.dataset['tradeKey']);
        }
        syncSelection();
    }

    function selectAll(): void {
        selection.selectAll(getKeyedResults().map(entry => entry.key));
        syncSelection();
    }

    function clearSelection(): boolean {
        const hadSelection = selection.size > 0;
        selection.clear();
        if (hadSelection) { syncSelection(); }
        return hadSelection;
    }

    function getContextMenu(): TradeContextMenu {
        contextMenu ??= createTradeContextMenu({
            getTargets: result => selection.has(getTradeKey(result.trade)) ? getSelectedResults() : [result],
            itemSearch: deps.itemSearch,
            buyInBulk: deps.buyInBulk,
        });
        return contextMenu;
    }

    /**
     * Create a trade row DOM element for a single result
     * @param result - Filter result to render as a row element
     * @returns Configured DOM element for the trade row
     */
    function createTradeRowElement(result: FilterResult): HTMLElement {
        const { trade: t } = result;

        const row = document.createElement('div');
        row.className = CSS_CLASSES.TRADE_ROW;
        row.setAttribute('role', 'row');
        // Focusable so the row's "open map" action works from the keyboard
        row.tabIndex = 0;
        row.dataset['x'] = String(t.x);
        row.dataset['y'] = String(t.y);
        row.dataset['z'] = String(t.z);
        row.dataset['world'] = t.world;
        getContextMenu().bind(row, result);

        const tradeKey = getTradeKey(t);
        row.dataset['tradeKey'] = tradeKey;

        const favorite = getFavoriteInfo(t);
        if (favorite.isFavorite) { row.classList.add('favorite'); }
        if (deps.getNewTradeKeys().has(tradeKey)) {
            row.classList.add('new-item');
            row.dataset['new'] = 'true';
        }
        setRowSelected(row, selection.has(tradeKey));

        // A new element per row: rendered once, never diffed
        render(buildTradeRowTemplate(result, {
            tradeKey,
            wantRegex: currentWantRegex,
            giveRegex: currentGiveRegex,
            deal: getDealDisplay(t, deps.getDeviation()(t)),
            trend: getRowTrend(t, deps.getTrendWindow()),
            isFavorite: favorite.isFavorite,
            starClass: favorite.starClass,
            inCartClass: cartStore.has(t) ? ' in-cart' : '',
            cartQuantity: cartStore.find(t)?.quantity ?? 0,
            distance: distanceFrom(distanceOrigin, t),
            onStarClick: (event: Event): void => {
                event.stopPropagation();
                const hadFocus = event.currentTarget === document.activeElement;
                deps.toggleFavorite(t.resultName);
                // The search re-rendered the row: the new star takes over the focus and shows the click
                const newStar = getElement('results').querySelector<HTMLElement>(`[data-trade-key="${CSS.escape(tradeKey)}"] .favorite-star`);
                if (hadFocus) { newStar?.focus(); }
                if (newStar) { flashRowButton(newStar); }
            },
            onCartClick: createAddToCartHandler(t),
            onCartContextMenu: createRemoveFromCartHandler(t),
        }), row);

        return row;
    }

    function renderResults(results: readonly FilterResult[], wantRegex: RegExp | undefined, giveRegex: RegExp | undefined, emptyHint?: EmptyResultsHint): void {
        const container = getElement('results');

        // Update global regex state for the row renderer
        currentWantRegex = wantRegex;
        currentGiveRegex = giveRegex;
        currentResults = results;
        keyedResults = undefined;
        distanceOrigin = deps.getDistanceOrigin();
        header.setDistanceTitle(deps.describeDistanceOrigin());
        // Rows that dropped out of the results can't be copied from view
        if (selection.size > 0) { selection.retain(new Set(getKeyedResults().map(entry => entry.key))); }

        const status = document.querySelector('#results-status');
        if (status) {
            status.textContent = results.length === 1 ? '1 trade found' : `${results.length.toLocaleString()} trades found`;
        }

        // Handle empty results
        if (results.length === 0) {
            virtualList?.destroy();
            virtualList = undefined;
            replaceContent(container, noResultsTemplate(emptyHint));
            return;
        }

        if (!virtualList) {
            // Drop a "no results" or load-error message before the list takes over
            container.replaceChildren();
            virtualList = createVirtualList(container, createTradeRowElement);
        }
        virtualList.setItems(results);
    }

    return {
        selectRow,
        selectAll,
        clearSelection,
        renderResults,
        renderHeader: header.render,
        updateSortArrows: header.updateSortArrows,
        isFilterCartOnly: () => filterCartOnly,
        getResults: () => currentResults,
        refreshRows: () => { virtualList?.setItems(currentResults); },
    };
}
