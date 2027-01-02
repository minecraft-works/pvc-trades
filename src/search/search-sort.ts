/**
 * Search, filtering, and multi-column sort: the handler that runs a search
 * on the page's trades and stores and renders the results.
 *
 * Uses a factory pattern: call {@link createSearchSortHandler} with
 * dependencies from the host module (main.ts) to get a handler object. The
 * pure parts are their own modules: result-filters.ts (filters, results,
 * Best per item), empty-results-hints.ts and sort-state.ts.
 *
 * @module search/search-sort
 */

import { getSharedWatchlist, isFavoritesFilterActive } from '../favorites/index.js';
import { configStore } from '../stores/config-store.js';
import { cartStore, favoritesStore } from '../stores/index.js';
import { trendStore } from '../stores/trend-store.js';
import type { Trade } from '../types.js';
import type { DeviationResult } from './deviation.js';
import { buildHiddenHint, buildLensHint, buildPriceChangeHint, type EmptyResultsHint } from './empty-results-hints.js';
import { splitExclusions } from './exclusion.js';
import type { DistanceOrigin } from './nearby.js';
import { parseExactQuery } from './query.js';
import { type CollectedResults, collectResults, isExcludedByQuickFilters, isOutsidePlace, pickBestResults } from './result-filters.js';
import { createItemScopeMatcher, isScopePartSet, type ScopePart, type SearchScope } from './scope.js';
import { type SortColumn, type SortDirection, sortResults } from './sort-results.js';
import { createSortState } from './sort-state.js';
import { getRegex } from './text-match.js';
import { createTradeFilter, type FilterResult } from './trade-filter.js';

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
        emptyHint?: EmptyResultsHint,
        options?: { readonly keepInView?: boolean }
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
    /** Whether a trade sells a map art picture (the picture filter); false until the map art index is in */
    sellsPicture: (trade: Trade, key: string) => boolean;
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
// Helpers
// ============================================================================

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

/**
 * Whether a trade is in a hidden shop or of a hidden owner. Picking a shop
 * or owner (the shop filter) shows all its trades, hidden or not.
 * @param deps - The handler's dependencies
 * @param trade - Trade to check
 * @param scope - Current search scope
 * @returns True if the trade should be hidden
 */
function isHiddenShop(deps: SearchSortDeps, trade: Trade, scope: SearchScope): boolean {
    return scope.shop === undefined && deps.isHiddenShop(trade);
}

/** The table header's toggles, read once per search: reading them per trade costs a DOM lookup each */
interface HeaderToggles {
    readonly cartOnly: boolean;
    /** The watchlist the "only watched" filter keeps, while it is on */
    readonly watched: { has: (name: string) => boolean } | undefined;
}

/**
 * Read the table header's toggles
 * @param deps - The handler's dependencies
 * @returns Them
 */
function readHeaderToggles(deps: SearchSortDeps): HeaderToggles {
    // A shared watchlist (opened from a link) stands in for the user's own while the filter is on
    return { cartOnly: deps.isFilterCartOnly(), watched: isFavoritesFilterActive() ? getSharedWatchlist() ?? favoritesStore : undefined };
}

/**
 * Whether header toggles, the shop and Nearby filters or trade filters exclude a trade before text matching
 * @param deps - The handler's dependencies
 * @param trade - Trade to check
 * @param scope - Current search scope
 * @param context - Where the Nearby filter measures from, and the header's toggles
 * @param context.origin - Where the Nearby filter measures from
 * @param context.toggles - The table header's toggles
 * @returns True if the trade should be hidden
 */
function isExcludedByFilters(
    deps: SearchSortDeps,
    trade: Trade,
    scope: SearchScope,
    context: { readonly origin: DistanceOrigin; readonly toggles: HeaderToggles },
): boolean {
    const { origin, toggles } = context;
    if (isOutsidePlace(trade, scope, origin)) { return true; }
    if (scope.picture && !deps.sellsPicture(trade, scope.picture.key)) { return true; }
    if (toggles.cartOnly && !cartStore.has(trade)) { return true; }
    if (toggles.watched && !toggles.watched.has(trade.resultName.toLowerCase())) { return true; }
    if (scope.priceChange && trendStore.forTrade(trade, scope.priceChange.window)?.direction !== scope.priceChange.direction) { return true; }
    return isExcludedByQuickFilters(trade, scope.filters, deps);
}

/**
 * Why a search found nothing: the lenses and biomes, the price change
 * filter, or the hidden shops
 * @param deps - The handler's dependencies
 * @param scope - Current search scope
 * @param collected - What the search left out
 * @returns Hint, or undefined
 */
function describeEmptyResults(deps: SearchSortDeps, scope: SearchScope, collected: CollectedResults): EmptyResultsHint | undefined {
    const lensHint = buildLensHint(collected.outsideLensCount, scope, deps.clearLenses);
    const priceChangeHint = buildPriceChangeHint(scope, lensHint, {
        trends: trendStore,
        historyConfigured: configStore.get().historyUrl !== undefined,
        now: Date.now(),
        removeFilter: deps.clearPriceChange,
    });
    return priceChangeHint ?? buildHiddenHint(collected.hiddenCount, deps.showHiddenShops);
}

/** What the last search matched, and from what: a count that leaves out a part the scope doesn't set can reuse it */
interface LastSearch {
    /** The search's inputs, compared one by one */
    readonly inputs: readonly unknown[];
    /** Each trade it kept, before Best per item */
    readonly matches: ReadonlyMap<Trade, FilterResult>;
}

/**
 * The inputs a search's matches depend on: the fields' text, the scope, the
 * trades and what the quick filters read; the origin as text, since it is
 * built anew at each call
 * @param deps - The handler's dependencies
 * @param context - The search's origin
 * @param context.origin - Where the Nearby filter measures from
 * @returns The inputs
 */
function searchInputs(deps: SearchSortDeps, context: { readonly origin: DistanceOrigin }): readonly unknown[] {
    return [
        deps.getInputValue('searchWant'), deps.getInputValue('searchGive'), deps.getScope(), deps.getAllTrades(),
        deps.getNewTradeKeys(), deps.getDeviation(), JSON.stringify(context.origin),
    ];
}

/**
 * The last search's matches, when a count leaving out a part may reuse them:
 * the search is the same, the part isn't set, and no filter reads what can
 * change without a new search (the cart, the watchlist, the price trends)
 * @param last - The last search, if any
 * @param inputs - The inputs now
 * @param state - What the count leaves out, the scope and the header's toggles
 * @param state.leaveOut - The part the count leaves out
 * @param state.scope - The scope now
 * @param state.toggles - The header's toggles now
 * @returns The matches, or undefined to search again
 */
function reusableMatches(
    last: LastSearch | undefined,
    inputs: readonly unknown[],
    state: { readonly leaveOut: ScopePart; readonly scope: SearchScope; readonly toggles: HeaderToggles },
): ReadonlyMap<Trade, FilterResult> | undefined {
    const { leaveOut, scope, toggles } = state;
    if (!last || isScopePartSet(scope, leaveOut) || scope.priceChange !== undefined || toggles.cartOnly || toggles.watched) { return undefined; }
    return inputs.every((input, index) => Object.is(input, last.inputs[index])) ? last.matches : undefined;
}

/**
 * A check for the current search (text, shop, header toggles, trade
 * filters, price change, lenses and biomes), leaving out one part: a field's lens or
 * biome, to count what each would show, or the shop or price change filter, to count
 * per seller or per change. While the part isn't set it is the last search
 * itself, whose matches are looked up instead of matching every trade again
 * @param deps - The handler's dependencies
 * @param leaveOut - The lens or biome of a field, or the shop, Nearby or price change filter
 * @param last - The last search's matches
 * @returns Match for a trade, or undefined when the search leaves it out
 */
function createSearchMatcher(deps: SearchSortDeps, leaveOut: ScopePart, last: LastSearch | undefined): (trade: Trade) => FilterResult | undefined {
    const scope = deps.getScope();
    const context = { origin: deps.getDistanceOrigin(), toggles: readHeaderToggles(deps) };
    const reused = reusableMatches(last, searchInputs(deps, context), { leaveOut, scope, toggles: context.toggles });
    if (reused) { return trade => reused.get(trade); }
    const filterScope = leaveOut === 'shop' || leaveOut === 'priceChange' || leaveOut === 'nearby' ? { ...scope, [leaveOut]: undefined } : scope;
    const isInside = createItemScopeMatcher(scope, leaveOut);
    const filter = createTradeFilter(deps.getInputValue('searchWant'), deps.getInputValue('searchGive'));
    return (trade) => {
        const passes = !isHiddenShop(deps, trade, filterScope) && !isExcludedByFilters(deps, trade, filterScope, context) && isInside(trade);
        return passes ? filter(trade) : undefined;
    };
}

/**
 * The highlighting of a search field's text, with the last pattern's regex kept
 * @returns Regex for a query: an exact query ("emerald") highlights the name inside
 *   the quotes; excluded terms are not in the rows. Undefined for no text.
 */
function createHighlighter(): (query: string) => Readonly<RegExp> | undefined {
    let cachedRegex: RegExp | undefined;
    let cachedPattern = '';
    const toRegex = (pattern: string): Readonly<RegExp> => {
        if (pattern === cachedPattern && cachedRegex) { return cachedRegex; }
        cachedPattern = pattern;
        cachedRegex = getRegex(pattern);
        return cachedRegex;
    };
    return (query) => {
        const text = splitExclusions(query).include;
        return text ? toRegex(parseExactQuery(text) ?? text) : undefined;
    };
}

/**
 * What the player asked, as opposed to the data it is asked of: the fields'
 * text, the scope (replaced as a whole when it changes), the sort and the
 * header's toggles. The same question over new shop data (a refresh, the
 * trends arriving) keeps the trade the player looks at in place; another
 * question is another list
 * @param deps - The handler's dependencies
 * @param sorts - The sort's columns
 * @param toggles - The header's toggles
 * @returns The question's parts, compared one by one
 */
function questionOf(deps: SearchSortDeps, sorts: ReadonlyMap<SortColumn, SortDirection>, toggles: HeaderToggles): readonly unknown[] {
    return [deps.getInputValue('searchWant'), deps.getInputValue('searchGive'), deps.getScope(), [...sorts].join(';'), toggles.cartOnly, toggles.watched];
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
    const sortState = createSortState();
    const highlight = createHighlighter();
    let searchDebounceTimer: number | undefined;
    let last: LastSearch | undefined;
    let lastQuestion: readonly unknown[] | undefined;

    function debouncedSearch(): void {
        if (searchDebounceTimer !== undefined) {
            cancelAnimationFrame(searchDebounceTimer);
        }
        searchDebounceTimer = requestAnimationFrame(() => {
            searchDebounceTimer = undefined;
            search();
        });
    }

    function search(): void {
        const wantQuery = deps.getInputValue('searchWant');
        const giveQuery = deps.getInputValue('searchGive');
        const scope = deps.getScope();
        const origin = deps.getDistanceOrigin();
        const context = { origin, toggles: readHeaderToggles(deps) };
        const wantRegex = highlight(wantQuery);
        const giveRegex = highlight(giveQuery);
        const collected = collectResults(deps.getAllTrades(), {
            isExcluded: trade => isExcludedByFilters(deps, trade, scope, context),
            match: createTradeFilter(wantQuery, giveQuery),
            isInside: createItemScopeMatcher(scope),
            isHidden: trade => isHiddenShop(deps, trade, scope),
        });
        last = { inputs: searchInputs(deps, context), matches: new Map(collected.results.map(result => [result.trade, result])) };
        const results = scope.filters.bestPerItem ? pickBestResults(collected.results, deps.getDeviation()) : collected.results;
        const sortedResults = sortResults(results, sortState.sorts, deps.getDeviation(), origin);
        const hint = sortedResults.length === 0 ? describeEmptyResults(deps, scope, collected) : undefined;
        const question = questionOf(deps, sortState.sorts, context.toggles);
        const keepInView = lastQuestion !== undefined && question.every((part, index) => Object.is(part, lastQuestion?.[index]));
        lastQuestion = question;
        deps.renderResults(sortedResults, wantRegex, giveRegex, hint, { keepInView });
        deps.onSearched(sortedResults.length);
    }

    function sortByColumn(column: SortColumn): void {
        sortState.clickColumn(column);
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
        createSearchMatcher: leaveOut => createSearchMatcher(deps, leaveOut, last),
        triggerSearch: search,
        getActiveSorts: () => sortState.sorts,
    };
}
