/**
 * Pure trade filtering: does a trade match the Buying and Paying queries,
 * and what should its row show (a shulker box found by its contents shows
 * the matching item).
 *
 * @module search/trade-filter
 */

import type { ShulkerItem, Trade, TradeEnchantment } from '../types.js';
import { getItemStackNames } from '../valuation/item-names.js';
import { createEnchantmentMatcher } from './enchant-match.js';
import { splitExclusions } from './exclusion.js';
import { exactName, parseExactQuery } from './query.js';
import { createQueryMatcher } from './text-match.js';

export interface FilterResult {
    readonly trade: Trade;
    readonly matchResult: boolean;
    readonly matchCost: boolean;
    readonly displayName: string;
    readonly displayAmount: number;
    /** Enchantments of the result the Buying query found (identifiers), shown in full */
    readonly resultEnchantMatches?: readonly string[] | undefined;
    /** Enchantments of the cost items the Paying query found (identifiers), shown in full */
    readonly costEnchantMatches?: readonly string[] | undefined;
}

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
    /** Matches an item by its enchantments (`search/enchant-match.ts`); undefined for an exact or empty query */
    readonly enchantmentMatcher: ((enchantments: readonly TradeEnchantment[], itemText: string) => readonly string[] | undefined) | undefined;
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
        nameMatches: exact === undefined ? flexible : (name) => exactName(name) === exact,
        enchantmentMatcher: exact === undefined && query ? createEnchantmentMatcher(query) : undefined,
        exact,
        flexible,
    };
}

/**
 * Match one side of a trade by its enchantments, together with its name ("elytra mending")
 * @param query - Prepared query
 * @param enchantments - Enchantments of the result or of the cost items
 * @param itemText - Lowercase text of the same side (`resultText`, `costText`)
 * @returns Identifiers of the enchantments the query names (empty when it only
 *          names the item), undefined when it does not match this way
 */
function matchEnchantments(query: Readonly<PreparedQuery>, enchantments: readonly TradeEnchantment[] | undefined, itemText: string): readonly string[] | undefined {
    return query.enchantmentMatcher && enchantments ? query.enchantmentMatcher(enchantments, itemText) : undefined;
}

/**
 * The enchantments to show in full and highlighted
 * @param found - Identifiers from {@link matchEnchantments}
 * @returns Them, undefined when there are none
 */
function toHighlights(found: readonly string[] | undefined): readonly string[] | undefined {
    return found && found.length > 0 ? found : undefined;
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

/**
 * The name an exact Buying query ("name") finds a trade by: the seller's name
 * for a renamed item or a named bundle ("Deck of Cards" on a Bundle), else the
 * item's
 * @param trade - The trade
 * @returns The name
 */
export function exactResultName(trade: Readonly<Pick<Trade, 'resultLabel' | 'resultName'>>): string {
    return trade.resultLabel ?? trade.resultName;
}

function checkWantQueryMatch(
    trade: Readonly<Trade>,
    wantQuery: Readonly<PreparedQuery>,
    enchantmentsMatch: boolean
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
    // Its enchantments, also together with the name ("elytra mending")
    if (enchantmentsMatch) {
        return { matchResult: true, displayName: trade.resultName, displayAmount: trade.resultAmount };
    }
    const shulkerMatch = findMatchingShulkerItem(trade.shulkerItems, wantQuery);
    if (shulkerMatch) {
        return { matchResult: true, displayName: shulkerMatch.name, displayAmount: shulkerMatch.amount };
    }
    return { matchResult: false, displayName: trade.resultName, displayAmount: trade.resultAmount };
}

/**
 * Whether a term matches the result side the way the Buying field matches it, enchantments included
 * @param trade - Trade
 * @param query - Prepared term
 * @returns Whether it matches
 */
function wantSideMatches(trade: Readonly<Trade>, query: Readonly<PreparedQuery>): boolean {
    const enchantmentsMatch = matchEnchantments(query, trade.enchantments, trade.resultText) !== undefined;
    return checkWantQueryMatch(trade, query, enchantmentsMatch).matchResult;
}

/**
 * Whether a term matches the cost side the way the Paying field matches it, enchantments included
 * @param trade - Trade
 * @param query - Prepared term
 * @returns Whether it matches
 */
function costSideMatches(trade: Readonly<Trade>, query: Readonly<PreparedQuery>): boolean {
    return matchEnchantments(query, trade.costEnchantments, trade.costText) !== undefined || costMatches(trade, query);
}

/**
 * Prepare the "want" (result) and "give" (cost) queries once, for filtering
 * many trades: the queries are parsed here, not again for every trade.
 * A trade passes when it has stock and matches both queries.
 * A query in double quotes ("emerald") matches the whole item name only.
 * A term with a leading "-" (`-netherite`, `-"map art"`) leaves out the
 * trades it would match in that field; a query of only such terms keeps
 * everything else.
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
    const wantTerms = splitExclusions(wantQuery);
    const giveTerms = splitExclusions(giveQuery);
    const want = prepareQuery(wantTerms.include);
    const give = prepareQuery(giveTerms.include);
    // An excluded term matches the way the field matches it, and leaves the trade out
    const wantExcluded = wantTerms.exclude.map(term => prepareQuery(term));
    const giveExcluded = giveTerms.exclude.map(term => prepareQuery(term));
    return (trade): Readonly<FilterResult> | undefined => {
        if (trade.stock === 0) { return undefined; }
        if (wantExcluded.some(term => wantSideMatches(trade, term))) { return undefined; }
        if (giveExcluded.some(term => costSideMatches(trade, term))) { return undefined; }

        const wantEnchantments = matchEnchantments(want, trade.enchantments, trade.resultText);
        const { matchResult, displayName, displayAmount } = checkWantQueryMatch(trade, want, wantEnchantments !== undefined);
        const giveEnchantments = matchEnchantments(give, trade.costEnchantments, trade.costText);
        const matchCost = give.isEmpty || giveEnchantments !== undefined || costMatches(trade, give);

        if (!want.isEmpty && !matchResult) { return undefined; }
        if (!give.isEmpty && !matchCost) { return undefined; }

        return {
            matchResult: !want.isEmpty && matchResult,
            matchCost: !give.isEmpty && matchCost,
            resultEnchantMatches: toHighlights(wantEnchantments),
            costEnchantMatches: toHighlights(giveEnchantments),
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
