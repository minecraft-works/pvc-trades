/**
 * Header row of the trade table: sortable column headers with arrows and
 * the watchlist (★) and cart filter toggles.
 *
 * @module rendering/table-header
 */

import { html } from 'lit-html';

import { COLUMNS, SORT, type SortColumn, type SortDirection } from '../search/sort-results.js';
import { getElement } from './dom.js';
import { icon } from './icons.js';
import { replaceContent } from './render.js';

/** What the header needs from the table */
export interface TableHeaderDeps {
    /** Current active sort columns */
    readonly getActiveSorts: () => ReadonlyMap<SortColumn, SortDirection>;
    /** Sort by a column (handles toggle logic) */
    readonly sortByColumn: (col: SortColumn) => void;
    /** Trigger a search refresh */
    readonly search: () => void;
    /** Flip the "cart only" filter; returns whether it is now on */
    readonly toggleCartOnly: () => boolean;
}

/** The rendered header */
export interface TableHeader {
    /** Render the header with sort arrows and filter toggles */
    readonly render: () => void;
    /** Update sort arrow indicators */
    readonly updateSortArrows: () => void;
    /** Say what the Dist column measures from; undefined for spawn */
    readonly setDistanceTitle: (title: string | undefined) => void;
}

/** Valid sort column identifiers for dataset.col type narrowing */
const VALID_SORT_COLUMNS: ReadonlySet<string> = new Set<SortColumn>(
    ['result-amt', 'result-name', 'cost-amt', 'cost-name', 'stock', 'dev', 'distance']
);

// Right-aligned columns get arrow before label, left-aligned get arrow after
const RIGHT_ALIGNED_COLS = new Set([COLUMNS.RESULT_AMT, COLUMNS.COST_AMT, 'stock', 'dev', 'distance']);

/** Tooltip of the Dist header while it measures from spawn */
const SPAWN_DISTANCE_TITLE = 'Overworld distance from spawn (0, 0) (Nether shops: their coordinates ×8)';

function isSortColumn(value: string): value is SortColumn {
    return VALID_SORT_COLUMNS.has(value);
}

/**
 * Run a handler on click and on Enter/Space, so header controls work from the keyboard.
 * @param element - Focusable header element
 * @param handler - Action to run
 */
function onActivate(element: Readonly<Element>, handler: () => void): void {
    element.addEventListener('click', handler);
    element.addEventListener('keydown', (event) => {
        if (!(event instanceof KeyboardEvent) || (event.key !== 'Enter' && event.key !== ' ')) { return; }
        event.preventDefault();
        handler();
    });
}

/**
 * Create the table header
 * @param deps - Sorting and filter callbacks
 * @returns Header with render and arrow updates
 */
export function createTableHeader(deps: TableHeaderDeps): TableHeader {
    let distanceTitle = SPAWN_DISTANCE_TITLE;

    function getArrow(col: string): string {
        if (!isSortColumn(col)) { return ''; }
        const direction = deps.getActiveSorts().get(col);
        if (!direction) { return ''; }
        return direction === SORT.ASC ? '↑' : '↓';
    }

    function updateSortArrows(): void {
        const [primaryColumn, primaryDirection] = [...deps.getActiveSorts().entries()][0] ?? [];
        for (const element of document.querySelectorAll<HTMLElement>('#table-header .header')) {
            const label = element.dataset['label'] ?? '';
            const col = element.dataset['col'] ?? '';
            const arrow = getArrow(col);
            element.textContent = RIGHT_ALIGNED_COLS.has(col) ? arrow + label : label + arrow;
            element.classList.toggle('active-sort', isSortColumn(col) && deps.getActiveSorts().has(col));
            element.removeAttribute('aria-sort');
            if (col === primaryColumn) {
                element.setAttribute('aria-sort', primaryDirection === SORT.ASC ? 'ascending' : 'descending');
            }
        }
    }

    function bindToggles(header: HTMLElement): void {
        for (const element of header.querySelectorAll<HTMLElement>('.header')) {
            onActivate(element, () => {
                const col = element.dataset['col'] ?? '';
                if (isSortColumn(col)) { deps.sortByColumn(col); }
            });
        }

        // Favorites filter toggle on header star
        const favHeader = header.querySelector('.fav-col-header');
        if (favHeader) {
            onActivate(favHeader, () => {
                favHeader.classList.toggle('active');
                deps.search();
            });
        }

        // Cart filter toggle
        const cartHeader = header.querySelector('.cart-col-header');
        if (cartHeader) {
            onActivate(cartHeader, () => {
                cartHeader.classList.toggle('active', deps.toggleCartOnly());
                deps.search();
            });
        }
    }

    function render(): void {
        const header = getElement('table-header');
        // The row role only once it has cells: an empty row is invalid ARIA
        header.setAttribute('role', 'row');
        replaceContent(header, html`
            <span class="col fav-col-header" role="columnheader" tabindex="0" title="Show only watchlist items">★</span>
            <span class="col header amt" role="columnheader" tabindex="0" data-col="result-amt" data-label="#" aria-label="Item amount" title="How many you get per trade">#</span>
            <span class="col header" role="columnheader" tabindex="0" data-col="result-name" data-label="Item" title="What you get">Item</span>
            <span class="col header amt" role="columnheader" tabindex="0" data-col="cost-amt" data-label="#" aria-label="Cost amount" title="How many you pay per trade">#</span>
            <span class="col header" role="columnheader" tabindex="0" data-col="cost-name" data-label="Cost" title="What you pay">Cost</span>
            <span class="col header dev-header" role="columnheader" tabindex="0" data-col="dev" data-label="Deal" title="Price against the market price of shops selling the item for the same currency: − cheaper (green), + dearer (orange), ≈ estimate, — too few shops">Deal</span>
            <span class="col header stock-header" role="columnheader" tabindex="0" data-col="stock" data-label="Stock" title="How many are left to buy, at most what the chest has room to be paid for (∞ admin shop; struck through: chest full)">Stock</span>
            <span class="col header distance-header" role="columnheader" tabindex="0" data-col="distance" data-label="Dist" title=${distanceTitle}>Dist</span>
            <span class="col cart-col-header" role="columnheader" tabindex="0" title="Show only trades in cart">${icon('cart')}<span class="visually-hidden">Cart</span></span>
        `);
        bindToggles(header);
        updateSortArrows();
    }

    function setDistanceTitle(title: string | undefined): void {
        distanceTitle = title ?? SPAWN_DISTANCE_TITLE;
        document.querySelector('#table-header .distance-header')?.setAttribute('title', distanceTitle);
    }

    return { render, updateSortArrows, setDistanceTitle };
}
