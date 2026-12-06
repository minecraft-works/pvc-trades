/**
 * Search, filtering, and multi-column sort logic.
 *
 * Uses a factory pattern: call {@link createSearchSortHandler} with
 * dependencies from the host module (main.ts) to get a handler object.
 *
 * Pure helpers are exported directly for reuse and testing.
 *
 * @module search/search-sort
 */

import {
    QUICK_SEARCH,
    SORT,
} from '../constants.js';
import { getSharedWatchlist, isFavoritesFilterActive } from '../favorites/index.js';
import { configStore } from '../stores/config-store.js';
import { cartStore, favoritesStore } from '../stores/index.js';
import { trendStore } from '../stores/trend-store.js';
import { getTradeKey } from '../trade-key.js';
import type {
    DeviationResult,
    EmptyResultsHint,
    FilterResult,
    QuickFilters,
    SortColumn,
    SortDirection,
    Trade,
} from '../types.js';
import { isFilledShulker } from '../valuation/item-identity.js';
import { confidentOnly } from './deviation.js';
import { splitExclusions } from './exclusion.js';
import { type DistanceOrigin, isWithinRadius } from './nearby.js';
import { describeNoPriceChanges, explainNoPriceChanges } from './price-change.js';
import { formatAvailableFrom, windowAvailableFrom } from './price-window-availability.js';
import { parseExactQuery, pickBestPerItem } from './query.js';
import { createItemScopeMatcher, getExcludedLensLabels, getItemScopeLabels, type ScopePart, type SearchScope } from './scope.js';
import { getRealStock, matchesShopFilter } from './shop-filter.js';
import { getNextColumnSort, sortResults } from './sort-results.js';
import { getRegex } from './text-match.js';
import { createTradeFilter } from './trade-filter.js';

/** "Deals only" shows trades at least this much below market */
const DEALS_ONLY_MAX_PERCENT = QUICK_SEARCH.DEALS_ONLY_MAX_PERCENT;

/**
 * Whether a trade buys or sells a filled shulker box
 * @param trade - Trade to check
 * @returns True if any side of the trade is a shulker box with contents
 */
function involvesFilledShulker(trade: Readonly<Trade>): boolean {
    return [trade.resultItem, trade.item1, trade.item2].some(item => item !== undefined && isFilledShulker(item));
}

/**
 * Whether the shop or Nearby filter excludes a trade
 * @param trade - Trade to check
 * @param scope - Current search scope
 * @param origin - Where the Nearby filter measures from
 * @returns True if the trade is in another shop or too far away
 */
function isOutsidePlace(trade: Trade, scope: SearchScope, origin: DistanceOrigin): boolean {
    if (scope.shop && !matchesShopFilter(trade, scope.shop)) { return true; }
    return scope.nearby !== undefined && !isWithinRadius(scope.nearby, origin, trade);
}

// ============================================================================
// Dependency & Handler interfaces
// ============================================================================

/**
 * Dependencies injected from the host module.
 *
 * Renderer deps (`renderResults`, `updateSortArrows`, `isFilterCartOnly`)
 * are lazy callbacks — the renderer is created after
 * the search handler but before any user interaction triggers `search()`.
 */
export interface SearchSortDeps {
    /** Return current trade list */
    getAllTrades: () => readonly Trade[];
    /** Return current deviation calculator */
    getDeviation: () => (t: Trade) => DeviationResult | undefined;
    /** Return set of new trade keys for highlighting */
    getNewTradeKeys: () => ReadonlySet<string>;
    /** Read trimmed lowercase value from an input element */
    getInputValue: (id: string) => string;
    /** Get a DOM element by id (throws if missing) */
    getElement: <T extends HTMLElement = HTMLElement>(id: string) => T;
    /** Render filtered results via virtual scroller (lazy: bound after renderer init) */
    renderResults: (
        results: readonly FilterResult[],
        wantRegex: Readonly<RegExp> | undefined,
        giveRegex: Readonly<RegExp> | undefined,
        emptyHint?: EmptyResultsHint
    ) => void;
    /** Update sort arrow indicators in header (lazy: bound after renderer init) */
    updateSortArrows: () => void;
    /** Whether "cart only" filter is active (lazy) */
    isFilterCartOnly: () => boolean;
    /** Lenses, biomes, shop filter and trade filters (lazy) */
    getScope: () => SearchScope;
    /** Where the Nearby filter, the distance sort and the Dist column measure from */
    getDistanceOrigin: () => DistanceOrigin;
    /** Remove the lenses and biomes, from the empty-results hint */
    clearLenses: () => void;
    /** Remove the price change filter, from the empty-results hint */
    clearPriceChange: () => void;
    /** Open the list of hidden shops and owners, from the empty-results hint */
    showHiddenShops: () => void;
    /** Whether a trade is in a shop the player hid (ADR-042) */
    isHiddenShop: (trade: Trade) => boolean;
    /** Called after every search with the number of results, e.g. to sync the URL and keep recent searches */
    onSearched: (resultCount: number) => void;
}

/**
 * Public API returned by the factory.
 */
export interface SearchSortHandler {
    /** Execute a full search: filter → sort → render */
    search: () => void;
    /** Debounced search (requestAnimationFrame) */
    debouncedSearch: () => void;
    /** Alias for search, used by features that trigger refresh */
    triggerSearch: () => void;
    /** Toggle sort direction on a column and re-search */
    sortByColumn: (col: SortColumn) => void;
    /** Clear an input field and refresh search */
    clearSearchInput: (inputId: string, clearButtonId: string) => void;
    /** Return current active sort columns for renderer */
    getActiveSorts: () => ReadonlyMap<SortColumn, SortDirection>;
    /**
     * A check for the current search without one part (a field's lens or
     * biome, or the shop filter), e.g. to count what each lens, biome or
     * seller would show (Best per item not applied)
     */
    createSearchMatcher: (leaveOut: ScopePart) => (trade: Trade) => FilterResult | undefined;
}

// ============================================================================
// Pure helpers (exported)
// ============================================================================

/**
 * A count of matching trades, for the empty-results hints
 * @param count - Trades
 * @returns e.g. "1 matching trade" or "1,234 matching trades"
 */
function countTrades(count: number): string {
    return count === 1 ? '1 matching trade' : `${count.toLocaleString()} matching trades`;
}

/**
 * Show or hide a clear button based on whether the associated input has content.
 * @param input - Input element to check for content
 * @param clearButtonId - ID of the clear button element to show or hide
 */
export function updateClearButtonVisibility(input: Readonly<HTMLInputElement>, clearButtonId: string): void {
    const button = document.querySelector(`#${clearButtonId}`);
    if (!button) { return; }
    button.classList.toggle('hidden', input.value.length === 0);
}

// ============================================================================
// Factory
// ============================================================================

/**
 * Create a search/sort handler with injected dependencies.
 *
 * Manages sort state, regex cache, and debounce timer as internal
 * closure state.
 * @param deps - Injected dependencies for the handler
 * @returns Search/sort handler bound to the provided dependencies
 */
export function createSearchSortHandler(deps: SearchSortDeps): SearchSortHandler {
    // Multi-column sort state (default: sort by deviation ascending)
    const activeSorts = new Map<SortColumn, SortDirection>([['dev', SORT.ASC]]);
    // Columns a click has reversed: the next click on one stops sorting by it
    const reversedSorts = new Set<SortColumn>();

    // Regex cache
    let cachedRegex: RegExp | undefined;
    let cachedPattern = '';
    let searchDebounceTimer: number | undefined;

    function getCachedRegex(pattern: string): Readonly<RegExp> {
        if (pattern === cachedPattern && cachedRegex) { return cachedRegex; }
        cachedPattern = pattern;
        cachedRegex = getRegex(pattern);
        return cachedRegex;
    }

    function debouncedSearch(): void {
        if (searchDebounceTimer !== undefined) {
            cancelAnimationFrame(searchDebounceTimer);
        }
        searchDebounceTimer = requestAnimationFrame(() => {
            searchDebounceTimer = undefined;
            search();
        });
    }

    /**
     * Whether a trade is in a hidden shop or of a hidden owner. Picking a shop
     * or owner (the shop filter) shows all its trades, hidden or not.
     * @param trade - Trade to check
     * @param scope - Current search scope
     * @returns True if the trade should be hidden
     */
    function isHiddenShop(trade: Trade, scope: SearchScope): boolean {
        return scope.shop === undefined && deps.isHiddenShop(trade);
    }

    /**
     * Whether header toggles, the shop and Nearby filters or trade filters exclude a trade before text matching
     * @param trade - Trade to check
     * @param scope - Current search scope
     * @param origin - Where the Nearby filter measures from
     * @returns True if the trade should be hidden
     */
    function isExcludedByFilters(trade: Trade, scope: SearchScope, origin: DistanceOrigin): boolean {
        if (isOutsidePlace(trade, scope, origin)) { return true; }
        if (deps.isFilterCartOnly() && !cartStore.has(trade)) { return true; }
        // A shared watchlist (opened from a link) stands in for the user's own while the filter is on
        if (isFavoritesFilterActive() && !(getSharedWatchlist() ?? favoritesStore).has(trade.resultName.toLowerCase())) { return true; }
        if (scope.priceChange && trendStore.forTrade(trade, scope.priceChange.window)?.direction !== scope.priceChange.direction) { return true; }
        return isExcludedByQuickFilters(trade, scope.filters);
    }

    /**
     * Whether the trade filters exclude a trade
     * @param trade - Trade to check
     * @param filters - Current trade filters
     * @returns True if the trade should be hidden
     */
    function isExcludedByQuickFilters(trade: Trade, filters: QuickFilters): boolean {
        if (filters.newOnly && !deps.getNewTradeKeys().has(getTradeKey(trade))) { return true; }
        if (filters.shulkersOnly && !involvesFilledShulker(trade)) { return true; }
        if (!filters.dealsOnly) { return false; }
        // A full chest refuses payment, so it is no deal (ADR-038)
        if (trade.chestFull === true) { return true; }
        // Cross-currency estimates are too uncertain to count as deals (ADR-019)
        const deviation = confidentOnly(deps.getDeviation())(trade);
        return deviation === undefined || deviation.percent > DEALS_ONLY_MAX_PERCENT;
    }

    /**
     * The empty-results hint when only the lenses and biomes (or the excluded lenses) hide matching trades
     * @param outsideCount - Trades that match everything but the lenses and biomes
     * @param scope - Current search scope
     * @returns Hint, or undefined when nothing is hidden by a lens or biome
     */
    function buildLensHint(outsideCount: number, scope: SearchScope): EmptyResultsHint | undefined {
        const names = getItemScopeLabels(scope);
        const excluded = getExcludedLensLabels(scope);
        if (outsideCount === 0 || names.length + excluded.length === 0) { return undefined; }
        const where = [
            ...(names.length > 0 ? [`outside ${names.join(' and ')}`] : []),
            ...(excluded.length > 0 ? [`in ${excluded.join(' and ')}`] : []),
        ].join(' or ');
        return {
            message: `${countTrades(outsideCount)} ${where}`,
            action: { label: 'Show all', run: deps.clearLenses },
        };
    }

    /**
     * The empty-results hint when only hidden shops and owners hold matching trades
     * @param hiddenCount - Matching trades in hidden shops
     * @returns Hint, or undefined when none are hidden
     */
    function buildHiddenHint(hiddenCount: number): EmptyResultsHint | undefined {
        if (hiddenCount === 0) { return undefined; }
        return {
            message: `${countTrades(hiddenCount)} in shops you hid`,
            action: { label: 'Hidden shops', run: deps.showHiddenShops },
        };
    }

    /**
     * Why nothing is found, when it is not the lenses and biomes: the price
     * change filter is on but its window has no trends, either not yet (the
     * history Worker has not answered, or the history is younger than the
     * window) or not at all (no history Worker, it failed, or nothing moved)
     * @param scope - Current search scope
     * @param lensHint - The lens hint, which goes first
     * @returns Hint, or undefined
     */
    function buildPriceChangeHint(scope: SearchScope, lensHint: EmptyResultsHint | undefined): EmptyResultsHint | undefined {
        if (lensHint || !scope.priceChange) { return lensHint; }
        const { window } = scope.priceChange;
        const { history } = trendStore;
        const availableFrom = windowAvailableFrom(history, window);
        const reason = explainNoPriceChanges({
            availableFrom,
            pending: configStore.get().historyUrl !== undefined && !trendStore.settled,
            hasWindow: trendStore.has(window),
            historyKnown: history !== undefined,
        });
        if (!reason) { return undefined; }
        const when = availableFrom === undefined ? undefined : formatAvailableFrom(availableFrom, { now: Date.now() });
        const message = describeNoPriceChanges(reason, window, when);
        return reason === 'loading' ? { message } : { message, action: { label: 'Remove filter', run: deps.clearPriceChange } };
    }

    /**
     * Trades matching the search, and how many more only the lenses and
     * biomes, or only the hidden shops, leave out
     * @param scope - Current search scope
     * @param wantQuery - Buying text
     * @param giveQuery - Paying text
     * @param origin - Where the Nearby filter measures from
     * @returns Matching results and the counts left out by the lenses and biomes and by the hidden shops
     */
    function collectResults(scope: SearchScope, wantQuery: string, giveQuery: string, origin: DistanceOrigin): { readonly results: readonly FilterResult[]; readonly outsideLensCount: number; readonly hiddenCount: number } {
        const isInside = createItemScopeMatcher(scope);
        const filter = createTradeFilter(wantQuery, giveQuery);
        const results: FilterResult[] = [];
        let outsideLensCount = 0;
        let hiddenCount = 0;
        for (const trade of deps.getAllTrades()) {
            const result = isExcludedByFilters(trade, scope, origin) ? undefined : filter(trade);
            if (!result) { continue; }
            if (!isInside(trade)) {
                outsideLensCount++;
            } else if (isHiddenShop(trade, scope)) {
                hiddenCount++;
            } else {
                results.push(result);
            }
        }
        return { results, outsideLensCount, hiddenCount };
    }

    /**
     * A check for the current search (text, shop, header toggles, trade
     * filters, price change, lenses and biomes), leaving out one part: a field's lens or
     * biome, to count what each would show, or the shop or price change filter, to count
     * per seller or per change
     * @param leaveOut - The lens or biome of a field, or the shop, Nearby or price change filter
     * @returns Match for a trade, or undefined when the search leaves it out
     */
    function createSearchMatcher(leaveOut: ScopePart): (trade: Trade) => FilterResult | undefined {
        const scope = deps.getScope();
        const origin = deps.getDistanceOrigin();
        const wantQuery = deps.getInputValue('searchWant');
        const giveQuery = deps.getInputValue('searchGive');
        const filterScope = leaveOut === 'shop' || leaveOut === 'priceChange' || leaveOut === 'nearby' ? { ...scope, [leaveOut]: undefined } : scope;
        const isInside = createItemScopeMatcher(scope, leaveOut);
        const filter = createTradeFilter(wantQuery, giveQuery);
        return (trade) => {
            const passes = !isHiddenShop(trade, filterScope) && !isExcludedByFilters(trade, filterScope, origin) && isInside(trade);
            return passes ? filter(trade) : undefined;
        };
    }

    function search(): void {
        const wantQuery = deps.getInputValue('searchWant');
        const giveQuery = deps.getInputValue('searchGive');
        const scope = deps.getScope();
        const origin = deps.getDistanceOrigin();

        // Exact queries ("emerald") highlight the name inside the quotes; excluded terms are not in the rows
        const wantText = splitExclusions(wantQuery).include;
        const giveText = splitExclusions(giveQuery).include;
        const wantRegex = wantText ? getCachedRegex(parseExactQuery(wantText) ?? wantText) : undefined;
        const giveRegex = giveText ? getCachedRegex(parseExactQuery(giveText) ?? giveText) : undefined;
        const collected = collectResults(scope, wantQuery, giveQuery, origin);
        let results = collected.results;

        if (scope.filters.bestPerItem) {
            const deviationCalc = deps.getDeviation();
            results = pickBestPerItem(
                results,
                r => r.displayName.toLowerCase(),
                // A full chest (ADR-038) loses to any offer that can be bought
                r => (r.trade.chestFull === true ? undefined : deviationCalc(r.trade)?.percent),
                r => getRealStock(r.trade)
            );
        }

        const sortedResults = sortResults(results, activeSorts, deps.getDeviation(), origin);
        const hint = sortedResults.length === 0
            ? buildPriceChangeHint(scope, buildLensHint(collected.outsideLensCount, scope)) ?? buildHiddenHint(collected.hiddenCount)
            : undefined;
        deps.renderResults(sortedResults, wantRegex, giveRegex, hint);
        deps.onSearched(sortedResults.length);
    }

    /**
     * Set a column's sort direction and make it the primary sort key.
     * @param column - Column to promote
     * @param direction - Sort direction to apply
     */
    function promoteSort(column: SortColumn, direction: SortDirection): void {
        const previous = [...activeSorts.entries()].filter(([col]) => col !== column);
        activeSorts.clear();
        activeSorts.set(column, direction);
        for (const [col, direction] of previous) { activeSorts.set(col, direction); }
    }

    function sortByColumn(column: SortColumn): void {
        const next = getNextColumnSort(column, { direction: activeSorts.get(column), reversed: reversedSorts.has(column) });
        if (next.direction === undefined) {
            activeSorts.delete(column);
        } else {
            promoteSort(column, next.direction);
        }
        if (next.reversed) {
            reversedSorts.add(column);
        } else {
            reversedSorts.delete(column);
        }
        deps.updateSortArrows();
        search();
    }

    function clearSearchInput(inputId: string, clearButtonId: string): void {
        const input = deps.getElement<HTMLInputElement>(inputId);
        input.value = '';
        updateClearButtonVisibility(input, clearButtonId);
        search();
        input.focus();
    }

    return {
        search,
        debouncedSearch,
        sortByColumn,
        clearSearchInput,
        createSearchMatcher,
        triggerSearch: search,
        getActiveSorts: () => activeSorts,
    };
}
