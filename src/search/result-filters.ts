/**
 * The search's filters past the text (pure): the place (shop, Nearby), the
 * trade filters (new, shulkers, deals), sorting the matches into results
 * and the trades only the lenses or the hidden shops leave out, and Best per
 * item. search-sort.ts runs them with the page's stores.
 *
 * @module search/result-filters
 */

import { QUICK_SEARCH } from '../constants/thresholds.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import { isFilledShulker } from '../valuation/item-names.js';
import { confidentOnly, type DeviationResult } from './deviation.js';
import { type DistanceOrigin, isWithinRadius } from './nearby.js';
import { pickBestPerItem } from './query.js';
import type { QuickFilters, SearchScope } from './scope.js';
import { getRealStock, matchesShopFilter } from './shop-filter.js';
import type { FilterResult } from './trade-filter.js';

/** What the trade filters look up besides the trade */
export interface QuickFilterLookups {
    /** Keys of the trades that appeared in the last 24 hours (ADR-034) */
    readonly getNewTradeKeys: () => ReadonlySet<string>;
    /** The current deviation lookup */
    readonly getDeviation: () => (trade: Trade) => DeviationResult | undefined;
}

/** How the search sorts the trades into results */
export interface ResultSieve {
    /** Whether the place, header toggles or trade filters leave a trade out, before its text is matched */
    readonly isExcluded: (trade: Trade) => boolean;
    /** The text match, or undefined when the text leaves the trade out */
    readonly match: (trade: Trade) => FilterResult | undefined;
    /** Whether the lenses and biomes keep a trade */
    readonly isInside: (trade: Trade) => boolean;
    /** Whether a trade is in a shop the player hid (ADR-042) */
    readonly isHidden: (trade: Trade) => boolean;
}

/** The results, and how many more matches only the lenses and biomes or only the hidden shops leave out */
export interface CollectedResults {
    readonly results: readonly FilterResult[];
    readonly outsideLensCount: number;
    readonly hiddenCount: number;
}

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
export function isOutsidePlace(trade: Trade, scope: SearchScope, origin: DistanceOrigin): boolean {
    if (scope.shop && !matchesShopFilter(trade, scope.shop)) { return true; }
    return scope.nearby !== undefined && !isWithinRadius(scope.nearby, origin, trade);
}

/**
 * Whether the trade filters exclude a trade: New only, Shulkers only, and
 * Deals only (a trade at least 75% below market, judged by enough shops: an
 * estimate is too uncertain, ADR-019, and a full chest is no deal, ADR-038)
 * @param trade - Trade to check
 * @param filters - Current trade filters
 * @param lookups - New trades and deviations
 * @returns True if the trade should be hidden
 */
export function isExcludedByQuickFilters(trade: Trade, filters: QuickFilters, lookups: QuickFilterLookups): boolean {
    if (filters.newOnly && !lookups.getNewTradeKeys().has(getTradeKey(trade))) { return true; }
    if (filters.shulkersOnly && !involvesFilledShulker(trade)) { return true; }
    if (!filters.dealsOnly) { return false; }
    if (trade.chestFull === true) { return true; }
    const deviation = confidentOnly(lookups.getDeviation())(trade);
    return deviation === undefined || deviation.percent > QUICK_SEARCH.DEALS_ONLY_MAX_PERCENT;
}

/**
 * Sort the trades into results, and count the matches only the lenses and
 * biomes, or only the hidden shops, leave out
 * @param trades - All trades
 * @param sieve - The search's checks
 * @returns Results in the order of the trades, and the counts left out
 */
export function collectResults(trades: readonly Trade[], sieve: ResultSieve): CollectedResults {
    const results: FilterResult[] = [];
    let outsideLensCount = 0;
    let hiddenCount = 0;
    for (const trade of trades) {
        const result = sieve.isExcluded(trade) ? undefined : sieve.match(trade);
        if (!result) { continue; }
        if (!sieve.isInside(trade)) {
            outsideLensCount++;
        } else if (sieve.isHidden(trade)) {
            hiddenCount++;
        } else {
            results.push(result);
        }
    }
    return { results, outsideLensCount, hiddenCount };
}

/**
 * Best per item: the best deal of each item, a full chest (ADR-038) losing
 * to any offer that can be bought, then the most real stock (ADR-024)
 * @param results - Results
 * @param getDeviation - Deviation lookup
 * @returns One result per item
 */
export function pickBestResults(results: readonly FilterResult[], getDeviation: (trade: Trade) => DeviationResult | undefined): readonly FilterResult[] {
    return pickBestPerItem(
        results,
        result => result.displayName.toLowerCase(),
        result => (result.trade.chestFull === true ? undefined : getDeviation(result.trade)?.percent),
        result => getRealStock(result.trade)
    );
}
