/**
 * Daily Deals Dashboard UI rendering and interaction.
 *
 * Uses a factory pattern: call {@link createDashboardUIHandler} with
 * dependencies from the host module (app/dashboard-setup.ts) to get a handler
 * object. Loaded on demand with the snapshot store (ADR-021).
 *
 * @module dashboard/dashboard-ui
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { DASHBOARD } from '../constants.js';
import { replaceContent } from '../rendering/render.js';
import { confidentOnly } from '../search/deviation.js';
import type { DeviationResult } from '../search/index.js';
import { getTradeKey } from '../trade-key.js';
import type { DashboardData, FavoriteItem,PriceDrop, Trade, TradeSnapshot, WatchlistHit } from '../types.js';
import { computeDashboardData, formatRelativeTime } from './dashboard-data.js';

// ============================================================================
// Constants
// ============================================================================

/** CSS class for delta comparison spans */
const DELTA_CLASS = 'dashboard-item-delta';
/** CSS class for dashboard section containers */
const SECTION_CLASS = 'dashboard-section';
/** ID of the clear-search-want button */
const CLEAR_SEARCH_WANT_ID = 'clear-search-want';

/** Dashboard banner selector */
const DASHBOARD_SELECTOR = '#deals-dashboard';
/** Dashboard toggle button selector */
const DASHBOARD_TOGGLE_SELECTOR = '#open-dashboard';

// ============================================================================
// Dependency & Handler interfaces
// ============================================================================

/**
 * Dependencies injected from the host module.
 */
export interface DashboardUIDependencies {
    /** Return current trade list */
    getAllTrades: () => readonly Trade[];
    /** Trigger a search refresh after clicking a dashboard link */
    search: () => void;
    /** Show every new trade: clear the search and turn on the "new trades only" filter */
    showNewTrades: () => void;
    /** Show / hide a clear button for the given input */
    updateClearButtonVisibility: (input: HTMLInputElement, clearButtonId: string) => void;
    /** Snapshot store – loadBaseline & appendIfDue */
    snapshotStore: {
        loadBaseline: () => TradeSnapshot | undefined;
        appendIfDue: (trades: readonly Trade[], getDeviation: (t: Trade) => DeviationResult | undefined) => void;
    };
    /** Favorites store – getAll */
    favoritesStore: {
        getAll: () => FavoriteItem[];
    };
    /** The trades shown as new (ADR-034): the history Worker's or the local ones, plus those that appeared in this visit */
    getNewTradeKeys: () => ReadonlySet<string>;
    /** Hand over the trades missing from the baseline snapshot: the new trades without a history Worker */
    setLocalNewTrades: (keys: readonly string[]) => void;
}

/**
 * The data of the start of the visit, taken when the dashboard is asked for:
 * its code loads on demand, and a refresh may land meanwhile
 */
export interface DashboardStart {
    /** Also save the trades as a baseline for later visits (current data only) */
    readonly saveSnapshot: boolean;
    /** The trades shown then */
    readonly trades: readonly Trade[];
    /** Their deviation calculator */
    readonly getDeviation: (trade: Trade) => DeviationResult | undefined;
}

/**
 * Public API returned by the factory.
 */
export interface DashboardUIHandler {
    /**
     * Load baseline, compute diff, render banner (called after data load)
     * @param start - The trades to compare with the baseline, and whether to save them as the next one
     */
    showDashboard: (start: DashboardStart) => void;
    /** Render the dashboard again after the new trades changed (nothing before it was shown) */
    update: () => void;
}

// ============================================================================
// Pure helpers
// ============================================================================

/**
 * Format a deviation value as a signed percentage string.
 * Uses the minus glyph (−) for negative values, matching the main trade table.
 * @param deviation - Numeric deviation percentage to format
 * @returns Signed percentage string, e.g. "+5%" or "−10%"
 */
function formatDeviationText(deviation: number): string {
    if (deviation > 0) { return `+${deviation}%`; }
    if (deviation < 0) { return `−${Math.abs(deviation)}%`; }
    return '0%';
}

/**
 * Build the delta comparison for a watchlist hit.
 * @param hit - Watchlist hit with current and optional previous deviation
 * @returns Template showing deviation change, or nothing if no prior data
 */
function buildWatchlistDelta(hit: WatchlistHit): TemplateResult | typeof nothing {
    if (hit.previousDeviation === undefined) { return nothing; }
    const diff = hit.currentDeviation - hit.previousDeviation;
    const previousText = formatDeviationText(hit.previousDeviation);
    if (diff < 0) {
        return html`<span class="${DELTA_CLASS} improved">(was ${previousText}) ↓ better</span>`;
    }
    if (diff > 0) {
        return html`<span class="${DELTA_CLASS}">(was ${previousText}) ↑ worse</span>`;
    }
    return html`<span class="${DELTA_CLASS}">(unchanged)</span>`;
}

/**
 * Link that searches for an item.
 * @param itemName - Item to search for
 * @returns Template for the item name link
 */
function itemLink(itemName: string): TemplateResult {
    return html`<span class="dashboard-item-name dashboard-item-link" data-search="${itemName}" title="Search for ${itemName}">${itemName}</span>`;
}

/**
 * Render a single watchlist hit item.
 * @param hit - Watchlist hit to render
 * @returns Template for a single watchlist item
 */
function renderWatchlistItem(hit: WatchlistHit): TemplateResult {
    const deviationClass = hit.currentDeviation < 0 ? 'good' : 'bad';
    const deviationText = formatDeviationText(hit.currentDeviation);
    return html`<div class="dashboard-item">
        ${itemLink(hit.itemName)}
        <span class="dashboard-item-dev ${deviationClass}">${deviationText}</span>
        ${buildWatchlistDelta(hit)}
    </div>`;
}

// ============================================================================
// DOM builders
// ============================================================================

/**
 * Build the watchlist hits section element.
 * @param hits - Watchlist hits to display
 * @returns Section element containing sorted watchlist hit items
 */
function buildWatchlistSection(hits: readonly WatchlistHit[]): HTMLDivElement {
    const section = document.createElement('div');
    section.className = SECTION_CLASS;
    const sorted = [...hits].toSorted((a, b) => a.currentDeviation - b.currentDeviation);
    render(html`
        <div class="dashboard-section-title">🔥 Watchlist Deals (${hits.length})</div>
        <div class="dashboard-section-items dashboard-items-grid">${sorted.map(hit => renderWatchlistItem(hit))}</div>
    `, section);
    return section;
}

/**
 * Build the new trades section element: the new items (most listings first),
 * each linking to a search, and a button that shows all new trades.
 * @param newTrades - The new trades in stock (ADR-034)
 * @returns Section element listing the new items
 */
function buildNewTradesSection(newTrades: readonly Trade[]): HTMLDivElement {
    const countsByName = new Map<string, number>();
    for (const trade of newTrades) {
        countsByName.set(trade.resultName, (countsByName.get(trade.resultName) ?? 0) + 1);
    }
    const sorted = [...countsByName].toSorted(([nameA, countA], [nameB, countB]) => countB - countA || nameA.localeCompare(nameB));
    const shown = sorted.slice(0, DASHBOARD.MAX_NEW_ITEMS);
    const hiddenCount = sorted.length - shown.length;

    const items = shown.map(([name, count]) => html`<span class="dashboard-new-item">
            ${itemLink(name)}${count > 1 ? html` <span class="${DELTA_CLASS}">×${count}</span>` : nothing}
        </span>`);
    const more = hiddenCount > 0 ? html`<span class="dashboard-new-item ${DELTA_CLASS}">+${plural(hiddenCount, 'more item')}</span>` : nothing;
    const total = newTrades.length;

    const section = document.createElement('div');
    section.className = SECTION_CLASS;
    render(html`
        <div class="dashboard-section-title">🆕 New in the last 24 hours (${total})</div>
        <div class="dashboard-summary">${plural(total, 'new listing')} appeared
            <button type="button" class="dashboard-show-new">Show all new trades</button>
        </div>
        <div class="dashboard-section-items dashboard-new-items">${items}${more}</div>
    `, section);
    return section;
}

/**
 * Format a count with a noun that gets an "s" unless the count is 1
 * @param count - Number of things
 * @param noun - Singular noun phrase
 * @returns E.g. "1 new listing" or "45 new listings"
 */
function plural(count: number, noun: string): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * Build the price drops section element.
 * Returns undefined when there are no drops below median.
 * @param drops - All candidate price drops
 * @returns Section element for below-median price drops, or undefined if none exist
 */
function buildPriceDropsSection(drops: readonly PriceDrop[]): HTMLDivElement | undefined {
    const belowMedian = drops.filter(drop => drop.newDeviation < 0);
    if (belowMedian.length === 0) { return undefined; }

    const section = document.createElement('div');
    section.className = SECTION_CLASS;
    const dropItems = belowMedian.map(drop => {
        const deviationText = formatDeviationText(drop.newDeviation);
        const oldText = formatDeviationText(drop.oldDeviation);
        return html`<div class="dashboard-item">
            ${itemLink(drop.itemName)}
            <span class="dashboard-item-dev good">${deviationText}</span>
            <span class="${DELTA_CLASS} improved">(was ${oldText})</span>
        </div>`;
    });
    render(html`
        <div class="dashboard-section-title">📉 Price Drops (${belowMedian.length})</div>
        <div class="dashboard-section-items dashboard-items-grid">${dropItems}</div>
    `, section);
    return section;
}

/**
 * Append dashboard sections (watchlist hits, new trades, price drops).
 * @param sectionsElement - Container element for the dashboard sections
 * @param data - Computed dashboard data to render, undefined without a baseline (only the new trades then)
 * @param newTrades - The new trades in stock
 */
function appendDashboardSections(sectionsElement: Element, data: DashboardData | undefined, newTrades: readonly Trade[]): void {
    sectionsElement.replaceChildren();

    if (data && data.watchlistHits.length > 0) {
        sectionsElement.append(buildWatchlistSection(data.watchlistHits));
    }
    if (newTrades.length > 0) {
        sectionsElement.append(buildNewTradesSection(newTrades));
    }
    if (data && data.priceDrops.length > 0) {
        const priceDropsSection = buildPriceDropsSection(data.priceDrops);
        if (priceDropsSection) {
            sectionsElement.append(priceDropsSection);
        }
    }
}

// ============================================================================
// Factory
// ============================================================================

/**
 * Create a Dashboard UI handler wired to the given dependencies. Loaded on
 * demand (app/dashboard-setup.ts) after the first data load.
 *
 * @param deps - Dependencies injected from the host module
 * @returns Handler with showDashboard and update
 * @example
 * ```ts
 * const dashboardUI = createDashboardUIHandler({
 *     getAllTrades: () => allTrades,
 *     search,
 *     showNewTrades,
 *     updateClearButtonVisibility,
 *     snapshotStore,
 *     favoritesStore,
 *     getNewTradeKeys: () => newTrades.get(),
 *     setLocalNewTrades: keys => { newTrades.setLocal(keys); },
 * });
 * dashboardUI.showDashboard({ saveSnapshot: true, trades: allTrades, getDeviation });
 * ```
 */
export function createDashboardUIHandler(deps: DashboardUIDependencies): DashboardUIHandler {
    /** Set once shown: the comparison with the baseline, `data` undefined without a baseline */
    let shown: { readonly data: DashboardData | undefined } | undefined;

    document.querySelector('#dismiss-dashboard')?.addEventListener('click', dismissDashboardBanner);

    /**
     * Wire click handlers on dashboard item links to populate search.
     * @param container - Container element whose links should be wired
     */
    function wireDashboardItemLinks(container: Element): void {
        for (const link of container.querySelectorAll('.dashboard-item-link')) {
            if (!(link instanceof HTMLElement) || link.dataset['clickWired']) { continue; }
            link.dataset['clickWired'] = '1';
            link.addEventListener('click', () => {
                const searchTerm = link.dataset['search'] ?? '';
                const wantInput = document.querySelector<HTMLInputElement>('#searchWant');
                if (!wantInput) { return; }
                wantInput.value = searchTerm;
                deps.updateClearButtonVisibility(wantInput, CLEAR_SEARCH_WANT_ID);
                deps.search();
                wantInput.focus();
            });
        }
    }

    /**
     * Render the dashboard banner with sections for watchlist hits, new trades,
     * and price drops, and show its toggle button while it has any
     * @param data - Comparison with the baseline, undefined without one
     */
    function renderDashboard(data: DashboardData | undefined): void {
        const newKeys = deps.getNewTradeKeys();
        // Out-of-stock trades are hidden from the results, so they are not listed here either
        const newTrades = newKeys.size === 0 ? [] : deps.getAllTrades().filter(trade => trade.stock > 0 && newKeys.has(getTradeKey(trade)));
        const hasContent = newTrades.length > 0 || (data !== undefined && (data.watchlistHits.length > 0 || data.priceDrops.length > 0));
        document.querySelector(DASHBOARD_TOGGLE_SELECTOR)?.classList.toggle('hidden', !hasContent);
        if (!hasContent) { dismissDashboardBanner(); }

        const title = document.querySelector('.dashboard-title');
        if (title) {
            replaceContent(title, data?.lastVisit === undefined
                ? html`📊 Daily deals`
                : html`📊 Since <span id="dashboard-time-ago">${formatRelativeTime(data.lastVisit)}</span>`);
        }

        const sectionsElement = document.querySelector('#dashboard-sections');
        if (!sectionsElement) { return; }

        appendDashboardSections(sectionsElement, data, newTrades);
        wireDashboardItemLinks(sectionsElement);
        sectionsElement.querySelector('.dashboard-show-new')?.addEventListener('click', () => {
            dismissDashboardBanner();
            deps.showNewTrades();
        });
    }

    function showDashboard(start: DashboardStart): void {
        const baseline = deps.snapshotStore.loadBaseline();
        const favorites = deps.favoritesStore.getAll();
        // Cross-currency estimates never count as price drops or watchlist hits (ADR-019)
        const currentGetDeviation = confidentOnly(start.getDeviation);

        const dashboardData = computeDashboardData(
            start.trades,
            currentGetDeviation,
            baseline,
            favorites,
            DASHBOARD.PRICE_DROP_THRESHOLD,
        );

        if (start.saveSnapshot) {
            deps.snapshotStore.appendIfDue(start.trades, currentGetDeviation);
        }

        // Without a baseline (a first visit) only the new trades can be shown
        shown = { data: baseline ? dashboardData : undefined };
        deps.setLocalNewTrades(dashboardData.newTradeKeys);
        renderDashboard(shown.data);
    }

    return {
        showDashboard,
        update: () => { if (shown) { renderDashboard(shown.data); } },
    };
}

/** Dismiss the dashboard banner */
function dismissDashboardBanner(): void {
    document.querySelector(DASHBOARD_SELECTOR)?.classList.add('hidden');
}