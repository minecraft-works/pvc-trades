/**
 * The items a search names, for the bulk planners (ADR-041): the Buying and
 * Paying fields each have a bulk button that plans the item their results
 * show, what they sell (Buying) or take (Paying). A query can name several
 * items ("elytra": a plain Elytra and one with Mending; "sword": many), so
 * the results are told apart by the planners' identity (bulk-item.ts
 * `getSoldStack`: a plain item by type, its block and shulker boxes of it
 * included; anything named, enchanted or with lore only as that exact stack),
 * each with what the table calls it and how many results show it. Pure.
 *
 * @module bulk/bulk-variants
 */

import { describeEnchantments } from '../enchantments.js';
import { splitExclusions } from '../search/exclusion.js';
import { parseExactQuery } from '../search/query.js';
import type { SearchSide } from '../search/scope.js';
import { createQueryMatcher } from '../search/text-match.js';
import type { FilterResult } from '../search/trade-filter.js';
import type { Item } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { describeItemStack, getItemStackNames } from '../valuation/item-names.js';
import { type BulkItem, getBulkItemOf, getSoldStack, toItemKey } from './bulk-item.js';
import type { BulkItemTitle } from './bulk-summary.js';

/** One item the results show */
export interface BulkVariant {
    /** Identity (`getSoldStack().key`): the same for a plain item, its block and its shulker boxes */
    readonly key: string;
    /** The item as the planner takes it */
    readonly item: BulkItem;
    /** As the table names it, enchantments abbreviated */
    readonly title: BulkItemTitle;
    /** Results that show it */
    readonly offers: number;
}

/**
 * The item as the table names it: a plain item by its name, any other stack
 * as its row does, with its enchantments' short badge
 * @param stack - The stack as a trade has it
 * @param item - The stack as the planner takes it
 * @returns Name and enchantments
 */
function titleOf(stack: Readonly<Item>, item: BulkItem): BulkItemTitle {
    if (item.stack === undefined) { return { name: item.name, enchantments: undefined, enchantmentsTitle: undefined }; }
    const enchantments = describeEnchantments([stack]);
    return {
        name: describeItemStack(stack).name,
        enchantments: enchantments.length > 0 ? enchantments.map(enchantment => enchantment.short).join(' · ') : undefined,
        enchantmentsTitle: enchantments.length > 0 ? `Enchantments: ${enchantments.map(enchantment => enchantment.label).join(', ')}` : undefined,
    };
}

/**
 * The stacks of a result that the field searched: the sold item for
 * Buying; for Paying the cost items its query names, or both when neither
 * does alone (a query of an enchantment and a name, say)
 * @param result - A result
 * @param side - The field
 * @param matches - Whether a cost item's names match the Paying query
 * @returns The stacks
 */
function stacksOf(result: Pick<FilterResult, 'trade'>, side: SearchSide, matches: (item: Readonly<Item>) => boolean): readonly Item[] {
    const { trade } = result;
    if (side === 'buy') { return [trade.resultItem]; }
    const costs = trade.item2 ? [trade.item1, trade.item2] : [trade.item1];
    const named = costs.filter(item => matches(item));
    return named.length > 0 ? named : costs;
}

/**
 * A test of a cost item against a field's query: by its names (shulker box
 * contents included), the whole name for a "quoted" query
 * @param query - The field's text
 * @returns Whether an item's names match it
 */
function createItemMatcher(query: string): (item: Readonly<Item>) => boolean {
    const { include } = splitExclusions(query);
    const exact = parseExactQuery(include);
    const flexible = createQueryMatcher(include);
    return item => getItemStackNames(item).some(name => (exact === undefined ? flexible(name) : name.toLowerCase() === exact));
}

/** Results of one name of an item */
interface NameTally {
    readonly item: BulkItem;
    readonly stack: Item;
    count: number;
}

/** A variant while counting, and the names its stacks go by */
interface Tally {
    readonly variant: Omit<BulkVariant, 'offers'>;
    offers: number;
    /** Results per name of the item (a Diamond block counts as Diamond, but keeps its name) */
    readonly names: Map<string, NameTally>;
}

/**
 * How well a variant matches what was typed: its name in full, a plain
 * item before an enchanted or named one
 * @param variant - Variant
 * @param typed - The query's text, as `toItemKey` reads it
 * @returns Higher is better
 */
function matchScore(variant: Pick<BulkVariant, 'item' | 'title'>, typed: string): number {
    if (toItemKey(variant.title.name) !== typed) { return 0; }
    return variant.item.stack === undefined ? 2 : 1;
}

/**
 * The items a field's results show, best match first: the item named in
 * full (a plain one before an enchanted one), then the one most results
 * show. A plain item is named as most of its results name it, so a search
 * for "diamond block" plans Diamond blocks and one for "diamond" plans
 * Diamond, though both are the same item.
 * @param results - The field's current results
 * @param side - "buy" for Buying (the sold items), "pay" for Paying (the cost items)
 * @param query - The field's text
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The variants; empty when no result names an item exactly (mixed shulker boxes, potions without a name)
 *
 * @example
 * findBulkVariants(results, 'buy', 'elytra', blockConversions); // [{ title: { name: 'Elytra' }, offers: 9 }, { title: { name: 'Elytra', enchantments: 'Mending · Unb III' }, offers: 3 }]
 */
export function findBulkVariants(
    results: readonly Pick<FilterResult, 'trade'>[],
    side: SearchSide,
    query: string,
    blockConversions: Readonly<BlockConversions>
): readonly BulkVariant[] {
    const matches = createItemMatcher(query);
    const tallies = new Map<string, Tally>();
    for (const result of results) {
        const seen = new Set<string>();
        for (const stack of stacksOf(result, side, matches)) {
            const sold = getSoldStack(stack, blockConversions);
            const item = sold && getBulkItemOf(stack, blockConversions);
            if (!sold || !item || seen.has(sold.key)) { continue; }
            seen.add(sold.key);
            const tally: Tally = tallies.get(sold.key) ?? { offers: 0, names: new Map<string, NameTally>(), variant: { item, key: sold.key, title: titleOf(stack, item) } };
            tally.offers++;
            const named = tally.names.get(item.name) ?? { item, stack, count: 0 };
            named.count++;
            tally.names.set(item.name, named);
            tallies.set(sold.key, tally);
        }
    }
    const { include } = splitExclusions(query);
    const typed = toItemKey(parseExactQuery(include) ?? include);
    const variants = [...tallies.values()].map(({ variant, offers, names }): BulkVariant => {
        if (variant.item.stack !== undefined) { return { ...variant, offers }; }
        // A plain item goes by the name typed, else by the one most of its results use
        const byName = [...names.values()].toSorted((a, b) => Number(toItemKey(b.item.name) === typed) - Number(toItemKey(a.item.name) === typed) || b.count - a.count);
        const [best] = byName;
        return best ? { key: variant.key, item: best.item, title: titleOf(best.stack, best.item), offers } : { ...variant, offers };
    });
    return variants.toSorted((a, b) => matchScore(b, typed) - matchScore(a, typed)
        || b.offers - a.offers
        || a.title.name.localeCompare(b.title.name)
        || (a.title.enchantments ?? '').localeCompare(b.title.enchantments ?? ''));
}
