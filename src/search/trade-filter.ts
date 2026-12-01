/**
 * Pure trade filtering: does a trade match the Buying and Paying queries,
 * and what should its row show (a shulker box found by its contents shows
 * the matching item).
 *
 * @module search/trade-filter
 */

import type { FilterResult, ShulkerItem, Trade } from '../types.js';
import { getItemStackNames } from '../valuation/item-identity.js';
import { parseExactQuery } from './query.js';
import { matchesQuery } from './text-match.js';

interface ShulkerMatchResult {
    matched: boolean;
    name: string;
    amount: number;
}

/**
 * Match a name against a query; a quoted query ("emerald") must match the whole name
 * @param name - Item name (any case)
 * @param query - Search query
 * @returns True if the name matches
 */
function nameMatches(name: string, query: string): boolean {
    const exact = parseExactQuery(query);
    return exact === undefined ? matchesQuery(name, query) : name.toLowerCase() === exact;
}

function costMatches(trade: Readonly<Trade>, query: string): boolean {
    if (parseExactQuery(query) === undefined) { return matchesQuery(trade.costText, query); }
    const names = [trade.item1, trade.item2].flatMap(item => (item ? getItemStackNames(item) : []));
    return names.some(name => nameMatches(name, query));
}

function findMatchingShulkerItem(
    shulkerItems: readonly ShulkerItem[] | undefined,
    query: string
): Readonly<ShulkerMatchResult> | undefined {
    if (!shulkerItems) { return undefined; }
    const isExact = parseExactQuery(query) !== undefined;
    const matched = shulkerItems.find(
        item => nameMatches(item.name, query) || (!isExact && matchesQuery(item.key, query))
    );
    if (matched) {
        return { matched: true, name: matched.name, amount: matched.total };
    }
    return undefined;
}

function checkWantQueryMatch(
    trade: Readonly<Trade>,
    wantQuery: string
): Readonly<{ matchResult: boolean; displayName: string; displayAmount: number }> {
    if (!wantQuery) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    if (nameMatches(trade.resultText, wantQuery) || (trade.resultLabel !== undefined && nameMatches(trade.resultLabel, wantQuery))) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    // Facts from lore (size, world) are found by plain queries, not by an exact "name"
    if (parseExactQuery(wantQuery) === undefined && trade.loreText && matchesQuery(trade.loreText, wantQuery)) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    const shulkerMatch = findMatchingShulkerItem(trade.shulkerItems, wantQuery);
    if (shulkerMatch) {
        return { matchResult: true, displayName: shulkerMatch.name, displayAmount: shulkerMatch.amount };
    }
    return { matchResult: false, displayName: trade.resultName, displayAmount: trade.resultAmount };
}

/**
 * Filter a trade based on "want" (result) and "give" (cost) queries.
 * Returns undefined if trade doesn't match or has zero stock.
 * A query in double quotes ("emerald") matches the whole item name only.
 * 
 * @param trade - Trade to filter
 * @param wantQuery - Filter for items you want to receive (empty = any)
 * @param giveQuery - Filter for items you give away (empty = any)
 * @returns FilterResult if matches, undefined otherwise
 * 
 * @example
 * const result = filterTrade(trade, 'diamond', 'emerald');
 * if (result) console.log(result.displayName, result.displayAmount);
 */
export function filterTrade(trade: Readonly<Trade>, wantQuery: string, giveQuery: string): Readonly<FilterResult> | undefined {
    if (trade.stock === 0) { return undefined; }

    const { matchResult, displayName, displayAmount } = checkWantQueryMatch(trade, wantQuery);
    const matchCost = !giveQuery || costMatches(trade, giveQuery);

    if (wantQuery && !matchResult) { return undefined; }
    if (giveQuery && !matchCost) { return undefined; }

    return {
        matchResult: Boolean(wantQuery && matchResult),
        matchCost: Boolean(giveQuery && matchCost),
        trade,
        displayName,
        displayAmount
    };
}
