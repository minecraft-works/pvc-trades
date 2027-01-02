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

import { html, type TemplateResult } from 'lit-html';

import { CSS_CLASSES } from '../constants/selectors.js';
import type { PriceWindow } from '../history/price-trend.js';
import { mapArtMarks } from '../map-art/map-art-marks.js';
import type { DeviationResult } from '../search/deviation.js';
import type { EmptyResultsHint } from '../search/empty-results-hints.js';
import { distanceFrom, type DistanceOrigin, SPAWN_ORIGIN } from '../search/nearby.js';
import type { SortColumn, SortDirection } from '../search/sort-results.js';
import type { FilterResult } from '../search/trade-filter.js';
import { cartStore } from '../stores/index.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import { createAddToCartHandler, createRemoveFromCartHandler, flashRowButton } from './cart-button.js';
import { getElement } from './dom.js';
import { renderTemplate, replaceContent } from './render.js';
import { createTableHeader } from './table-header.js';
import { buildTradeRowTemplate } from './trade-cells.js';
import { createTradeContextMenu, type TradeContextMenu } from './trade-context-menu.js';
import type { ItemSearch } from './trade-context-menu-view.js';
import { createResultsSelection, setRowSelected } from './trade-renderer-selection.js';
import { getDealDisplay, getFavoriteInfo, getRowTrend } from './trade-row-status.js';
import { createVirtualList, type KeepInView, type VirtualList } from './virtual-list.js';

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
}

/** How a search's results are drawn */
export interface RenderOptions {
    /** The same search as the rows shown (new shop data, trends): keep the trade in the middle of the window in place */
    readonly keepInView?: boolean;
}

/** The trade rows keep a trade in view by its key (the same trade in the old and the new shop data) */
const KEEP_TRADE_IN_VIEW: KeepInView<FilterResult> = { keyOf: result => getTradeKey(result.trade) };

/**
 * Public API returned by the factory.
 */
export interface TradeRendererHandler {
    /**
     * Render trade results using virtual scrolling (the column header with the first drawing). With
     * `keepInView` (the same search, new data), the trade in the middle of the window stays there
     */
    renderResults: (results: readonly FilterResult[], wantRegex: RegExp | undefined, giveRegex: RegExp | undefined, emptyHint?: EmptyResultsHint, options?: RenderOptions) => void;
    /** Show a message in place of the rows (a load error, loading again): one row under the column header, as "No trades found" */
    showMessage: (content: TemplateResult) => void;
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
 * A message in the trade table, in place of its rows: one row with one cell,
 * under the column header, the same frame for every message
 * @param content - What it says
 * @returns The message row
 */
function messageRowTemplate(content: TemplateResult): TemplateResult {
    return html`<div class="no-results" role="row"><div role="gridcell">${content}</div></div>`;
}

/**
 * The "no trades found" message
 * @param emptyHint - Why nothing was found and how to widen the search, if known
 * @returns What it says
 */
function noResultsTemplate(emptyHint: EmptyResultsHint | undefined): TemplateResult {
    const action = emptyHint?.action;
    const button = action && html` · <button type="button" class="no-results-action" @click=${action.run}>${action.label}</button>`;
    const hint = emptyHint
        ? html`<p class="no-results-hint">${emptyHint.message}${button}</p>`
        : html`<p>Try a different search term</p>`;
    return html`<h2>No trades found</h2>${hint}`;
}

/** What the rows of one rendering of the results share */
interface RowView {
    readonly wantRegex: RegExp | undefined;
    readonly giveRegex: RegExp | undefined;
    /** Where the rows measure their distance from */
    readonly distanceOrigin: DistanceOrigin;
}

/**
 * The star's click: watch the item, or stop watching it. The search
 * redraws the row (the focus stays on its star, as in every redraw): the new star shows the click.
 * @param event - The click
 * @param tradeKey - The row's trade
 * @param toggle - Toggles the item on the watchlist
 */
function onStarClick(event: Event, tradeKey: string, toggle: () => void): void {
    event.stopPropagation();
    toggle();
    const newStar = getElement('results').querySelector<HTMLElement>(`[data-trade-key="${CSS.escape(tradeKey)}"] .favorite-star`);
    if (newStar) { flashRowButton(newStar); }
}

/**
 * Create a trade row DOM element for a single result
 * @param result - Filter result to render as a row element
 * @param deps - The host's lookups, asked again for every row (rows are drawn as they scroll into view)
 * @param view - What the rows of this rendering share
 * @param isSelected - Whether a trade is selected
 * @param bindMenu - Gives the row its context menu
 * @returns Configured DOM element for the trade row
 */
function createTradeRowElement(
    result: FilterResult,
    deps: TradeRendererDeps,
    view: RowView,
    isSelected: (tradeKey: string) => boolean,
    bindMenu: (row: HTMLElement, result: FilterResult) => void,
): HTMLElement {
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
    bindMenu(row, result);

    const tradeKey = getTradeKey(t);
    row.dataset['tradeKey'] = tradeKey;

    const favorite = getFavoriteInfo(t);
    if (favorite.isFavorite) { row.classList.add('favorite'); }
    if (deps.getNewTradeKeys().has(tradeKey)) {
        row.classList.add('new-item');
        row.dataset['new'] = 'true';
    }
    if (t.chestFull === true) { row.classList.add('chest-full'); }
    setRowSelected(row, isSelected(tradeKey));

    // A new element per row: rendered once, never diffed
    renderTemplate(buildTradeRowTemplate(result, {
        tradeKey,
        wantRegex: view.wantRegex,
        giveRegex: view.giveRegex,
        deal: getDealDisplay(t, deps.getDeviation()(t)),
        trend: getRowTrend(t, deps.getTrendWindow()),
        hasMapArt: mapArtMarks.has(t),
        isFavorite: favorite.isFavorite,
        starClass: favorite.starClass,
        inCartClass: cartStore.has(t) ? ' in-cart' : '',
        cartQuantity: cartStore.find(t)?.quantity ?? 0,
        distance: distanceFrom(view.distanceOrigin, t),
        onStarClick: (event: Event): void => { onStarClick(event, tradeKey, () => { deps.toggleFavorite(t.resultName); }); },
        onCartClick: createAddToCartHandler(t),
        onCartContextMenu: createRemoveFromCartHandler(t),
    }), row);

    return row;
}

/** Controls of a row that can have the focus, in their order */
const ROW_CONTROLS = 'button, a[href]';

/**
 * Redraw the rows, keeping the keyboard focus on the trade it was on: new
 * trades listed above it move that trade down, and the focus kept by place
 * (ADR-066) would be left on whichever trade took its row, where Enter or +
 * acts on a trade the player never chose. When the trade is no longer drawn,
 * the focus stays where the place-based keeper put it.
 * @param container - The rows' container
 * @param redraw - Draws the rows again
 */
function keepFocusOnTrade(container: HTMLElement, redraw: () => void): void {
    const active = document.activeElement;
    const row = active instanceof HTMLElement && container.contains(active) ? active.closest<HTMLElement>(`.${CSS_CLASSES.TRADE_ROW}`) : undefined;
    const key = row?.dataset['tradeKey'];
    const control = row && active !== row ? [...row.querySelectorAll(ROW_CONTROLS)].findIndex(element => element === active) : -1;
    redraw();
    if (key === undefined) { return; }
    const moved = [...container.querySelectorAll<HTMLElement>(`.${CSS_CLASSES.TRADE_ROW}`)].find(candidate => candidate.dataset['tradeKey'] === key);
    if (!moved || moved.contains(document.activeElement)) { return; }
    const target = control === -1 ? moved : moved.querySelectorAll<HTMLElement>(ROW_CONTROLS)[control] ?? moved;
    target.focus({ preventScroll: true });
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
    let contextMenu: TradeContextMenu | undefined;
    const selection = createResultsSelection();
    let currentResults: readonly FilterResult[] = [];
    let view: RowView = { wantRegex: undefined, giveRegex: undefined, distanceOrigin: SPAWN_ORIGIN };

    const header = createTableHeader({
        getActiveSorts: deps.getActiveSorts,
        sortByColumn: deps.sortByColumn,
        search: deps.search,
        toggleCartOnly: () => {
            filterCartOnly = !filterCartOnly;
            return filterCartOnly;
        },
    });

    function bindMenu(row: HTMLElement, result: FilterResult): void {
        contextMenu ??= createTradeContextMenu({
            getTargets: target => selection.has(getTradeKey(target.trade)) ? selection.getSelected() : [target],
            itemSearch: deps.itemSearch,
        });
        contextMenu.bind(row, result);
    }

    /** The table's frame, drawn with whatever it shows first (rows or a message): its column header */
    let framed = false;
    function frame(): HTMLElement {
        if (!framed) {
            header.render();
            framed = true;
        }
        return getElement('results');
    }

    function showMessage(content: TemplateResult): void {
        const container = frame();
        virtualList?.destroy();
        virtualList = undefined;
        replaceContent(container, messageRowTemplate(content));
    }

    function renderResults(results: readonly FilterResult[], wantRegex: RegExp | undefined, giveRegex: RegExp | undefined, emptyHint?: EmptyResultsHint, options: RenderOptions = {}): void {
        const container = frame();

        currentResults = results;
        view = { wantRegex, giveRegex, distanceOrigin: deps.getDistanceOrigin() };
        header.setDistanceTitle(deps.describeDistanceOrigin());
        selection.setResults(results);

        const status = document.querySelector('#results-status');
        if (status) {
            status.textContent = results.length === 1 ? '1 trade found' : `${results.length.toLocaleString()} trades found`;
        }

        // Handle empty results
        if (results.length === 0) {
            showMessage(noResultsTemplate(emptyHint));
            return;
        }

        if (!virtualList) {
            // Drop a "no results" or load-error message before the list takes over
            container.replaceChildren();
            virtualList = createVirtualList(container, result => createTradeRowElement(result, deps, view, selection.has, bindMenu));
        }
        const list = virtualList;
        keepFocusOnTrade(container, () => { list.setItems(results, options.keepInView === true ? KEEP_TRADE_IN_VIEW : undefined); });
    }

    return {
        renderResults,
        showMessage,
        selectRow: selection.selectRow,
        selectAll: selection.selectAll,
        clearSelection: selection.clearSelection,
        updateSortArrows: header.updateSortArrows,
        isFilterCartOnly: () => filterCartOnly,
        getResults: () => currentResults,
        refreshRows: () => { virtualList?.setItems(currentResults); },
    };
}
