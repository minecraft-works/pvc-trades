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
import { confidentOnly } from '../search/deviation.js';
import type { DeviationResult } from '../search/index.js';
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
    /** Trigger a search refresh after clicking a dashboard link */
    search: () => void;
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
    /** Hand over the trades missing from the baseline snapshot: the new trades without a history Worker (ADR-034) */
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
 * Append dashboard sections (watchlist hits, price drops). The new trades are
 * the "New (24 h)" filter, not a section (ADR-034).
 * @param sectionsElement - Container element for the dashboard sections
 * @param data - Computed dashboard data to render
 */
function appendDashboardSections(sectionsElement: Element, data: DashboardData): void {
    sectionsElement.replaceChildren();

    if (data.watchlistHits.length > 0) {
        sectionsElement.append(buildWatchlistSection(data.watchlistHits));
    }
    if (data.priceDrops.length > 0) {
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
 * @returns Handler with showDashboard
 * @example
 * ```ts
 * const dashboardUI = createDashboardUIHandler({
 *     search,
 *     updateClearButtonVisibility,
 *     snapshotStore,
 *     favoritesStore,
 *     setLocalNewTrades: keys => { newTrades.setLocal(keys); },
 * });
 * dashboardUI.showDashboard({ saveSnapshot: true, trades: allTrades, getDeviation });
 * ```
 */
export function createDashboardUIHandler(deps: DashboardUIDependencies): DashboardUIHandler {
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
     * Render the dashboard banner with sections for watchlist hits and price drops.
     * @param data - Computed dashboard data to render
     */
    function renderDashboard(data: DashboardData): void {
        const dashboard = document.querySelector(DASHBOARD_SELECTOR);
        if (!dashboard) { return; }

        const timeAgoElement = document.querySelector('#dashboard-time-ago');
        if (timeAgoElement && data.lastVisit) {
            timeAgoElement.textContent = formatRelativeTime(data.lastVisit);
        }

        const sectionsElement = document.querySelector('#dashboard-sections');
        if (!sectionsElement) { return; }

        appendDashboardSections(sectionsElement, data);
        wireDashboardItemLinks(sectionsElement);
        document.querySelector('#dismiss-dashboard')?.addEventListener('click', dismissDashboardBanner);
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
        deps.setLocalNewTrades(dashboardData.newTradeKeys);

        const hasContent = dashboardData.watchlistHits.length > 0 || dashboardData.priceDrops.length > 0;
        // Without a baseline (a first visit) there is nothing to compare with
        if (!hasContent || !baseline) { return; }
        document.querySelector(DASHBOARD_TOGGLE_SELECTOR)?.classList.remove('hidden');
        renderDashboard(dashboardData);
    }

    return { showDashboard };
}

/** Dismiss the dashboard banner */
function dismissDashboardBanner(): void {
    document.querySelector(DASHBOARD_SELECTOR)?.classList.add('hidden');
}