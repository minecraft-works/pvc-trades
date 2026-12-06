/**
 * Pure trade filtering: does a trade match the Buying and Paying queries,
 * and what should its row show (a shulker box found by its contents shows
 * the matching item).
 *
 * @module search/trade-filter
 */

import type { FilterResult, ShulkerItem, Trade, TradeEnchantment } from '../types.js';
import { getItemStackNames } from '../valuation/item-identity.js';
import { createEnchantmentMatcher } from './enchant-match.js';
import { parseExactQuery } from './query.js';
import { createQueryMatcher } from './text-match.js';

interface ShulkerMatchResult {
    matched: boolean;
    name: string;
    amount: number;
}

/** A query read once per search, not once per trade */
interface PreparedQuery {
    /** The query is empty: it matches everything */
    readonly isEmpty: boolean;
    /** The lowercase name of an exact query ("emerald"), undefined for a normal query */
    readonly exact: string | undefined;
    /** Flexible match of a text against the query (the query as typed, quotes and all) */
    readonly flexible: (text: string) => boolean;
    /** Match a name: the whole name for an exact query, flexibly otherwise */
    readonly nameMatches: (name: string) => boolean;
    /** Finds the enchantments a plain query names; undefined for an exact or empty query */
    readonly enchantmentMatcher: ((enchantments: readonly TradeEnchantment[]) => readonly string[]) | undefined;
}

/**
 * Read a query once: its exact form and its flexible matcher
 * @param query - Search query
 * @returns Prepared query
 */
function prepareQuery(query: string): PreparedQuery {
    const exact = parseExactQuery(query);
    const flexible = createQueryMatcher(query);
    return {
        isEmpty: !query,
        nameMatches: exact === undefined ? flexible : (name) => name.toLowerCase() === exact,
        enchantmentMatcher: exact === undefined && query ? createEnchantmentMatcher(query) : undefined,
        exact,
        flexible,
    };
}

/**
 * The enchantments of one side of a trade that a query names, to show them in full
 * @param query - Prepared query
 * @param enchantments - Enchantments of the result or of the cost items
 * @returns Identifiers of the enchantments found, undefined when none
 */
function findEnchantments(query: Readonly<PreparedQuery>, enchantments: readonly TradeEnchantment[] | undefined): readonly string[] | undefined {
    if (!query.enchantmentMatcher || !enchantments) { return undefined; }
    const found = query.enchantmentMatcher(enchantments);
    return found.length > 0 ? found : undefined;
}

function costMatches(trade: Readonly<Trade>, query: Readonly<PreparedQuery>): boolean {
    if (query.exact === undefined) { return query.flexible(trade.costText); }
    const names = [trade.item1, trade.item2].flatMap(item => (item ? getItemStackNames(item) : []));
    return names.some(name => query.nameMatches(name));
}

function findMatchingShulkerItem(
    shulkerItems: readonly ShulkerItem[] | undefined,
    query: Readonly<PreparedQuery>
): Readonly<ShulkerMatchResult> | undefined {
    if (!shulkerItems) { return undefined; }
    const isExact = query.exact !== undefined;
    const matched = shulkerItems.find(
        item => query.nameMatches(item.name) || (!isExact && query.flexible(item.key))
    );
    if (matched) {
        return { matched: true, name: matched.name, amount: matched.total };
    }
    return undefined;
}

function checkWantQueryMatch(
    trade: Readonly<Trade>,
    wantQuery: Readonly<PreparedQuery>
): Readonly<{ matchResult: boolean; displayName: string; displayAmount: number }> {
    if (wantQuery.isEmpty) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    if (wantQuery.nameMatches(trade.resultText) || (trade.resultLabel !== undefined && wantQuery.nameMatches(trade.resultLabel))) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    // Facts from lore (size, world) are found by plain queries, not by an exact "name"
    if (wantQuery.exact === undefined && trade.loreText && wantQuery.flexible(trade.loreText)) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    // Enchantments too, also together with the name ("elytra mending")
    if (wantQuery.exact === undefined && trade.enchantText && wantQuery.flexible(`${trade.resultText} ${trade.enchantText}`)) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    const shulkerMatch = findMatchingShulkerItem(trade.shulkerItems, wantQuery);
    if (shulkerMatch) {
        return { matchResult: true, displayName: shulkerMatch.name, displayAmount: shulkerMatch.amount };
    }
    return { matchResult: false, displayName: trade.resultName, displayAmount: trade.resultAmount };
}

/**
 * Prepare the "want" (result) and "give" (cost) queries once, for filtering
 * many trades: the queries are parsed here, not again for every trade.
 * A trade passes when it has stock and matches both queries.
 * A query in double quotes ("emerald") matches the whole item name only.
 *
 * @param wantQuery - Filter for items you want to receive (empty = any)
 * @param giveQuery - Filter for items you give away (empty = any)
 * @returns Function giving a trade's result, or undefined when it doesn't match or has zero stock
 *
 * @example
 * const filter = createTradeFilter('diamond', 'emerald');
 * const results = trades.map(filter).filter(result => result !== undefined);
 */
export function createTradeFilter(wantQuery: string, giveQuery: string): (trade: Readonly<Trade>) => Readonly<FilterResult> | undefined {
    const want = prepareQuery(wantQuery);
    const give = prepareQuery(giveQuery);
    return (trade): Readonly<FilterResult> | undefined => {
        if (trade.stock === 0) { return undefined; }

        const { matchResult, displayName, displayAmount } = checkWantQueryMatch(trade, want);
        const matchCost = give.isEmpty || costMatches(trade, give);

        if (!want.isEmpty && !matchResult) { return undefined; }
        if (!give.isEmpty && !matchCost) { return undefined; }

        return {
            matchResult: !want.isEmpty && matchResult,
            matchCost: !give.isEmpty && matchCost,
            resultEnchantMatches: matchResult ? findEnchantments(want, trade.enchantments) : undefined,
            costEnchantMatches: matchCost ? findEnchantments(give, trade.costEnchantments) : undefined,
            trade,
            displayName,
            displayAmount,
        };
    };
}

/**
 * Filter a trade based on "want" (result) and "give" (cost) queries.
 * Returns undefined if trade doesn't match or has zero stock. To filter many
 * trades with the same queries, use {@link createTradeFilter}.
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
    return createTradeFilter(wantQuery, giveQuery)(trade);
}
