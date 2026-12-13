/**
 * What the search fields suggest: item names and shops, recomputed only when
 * the trade list changes.
 *
 * @module app/search-suggestions
 */

import { collectItemNames } from '../search/query.js';
import { collectShopSuggestions, type ShopSuggestion } from '../search/shop-filter.js';
import type { Trade } from '../types.js';

/**
 * Keep a value computed from the trade list until the list changes
 * @param compute - Computes the value from a list
 * @returns The value for a list
 */
function perTradeList<T>(compute: (trades: readonly Trade[]) => T): (trades: readonly Trade[]) => T {
    let source: { trades: readonly Trade[]; value: T } | undefined;
    return (trades) => {
        if (source?.trades !== trades) { source = { trades, value: compute(trades) }; }
        return source.value;
    };
}

/** Unique item names of a trade list: "want" for Buying, "give" for Paying */
export const suggestedNames: (trades: readonly Trade[]) => { readonly want: readonly string[]; readonly give: readonly string[] } = perTradeList(collectItemNames);

/** One suggestion per owner and per named shop of a trade list */
export const suggestedShops: (trades: readonly Trade[]) => readonly ShopSuggestion[] = perTradeList(collectShopSuggestions);
