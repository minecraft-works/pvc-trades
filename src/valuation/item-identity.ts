/**
 * Item Identity for Valuation
 *
 * Decides which items can share a market price. Enchanted variants get their
 * own price key (except enchantments that only make an item glow), a renamed
 * item is priced as its type with its name ("Dirt “Diamond”", never as a
 * Diamond), shulker boxes are valued by their contents, blocks that craft
 * back into their base are counted in base units, and items whose variant is
 * missing from the shop data (potion effect, book contents, stored
 * enchantments) cannot be priced at all. How an item is named and shown is
 * item-names.ts.
 *
 * @module valuation/item-identity
 */

import { isCosmeticEnchant } from '../item-facts.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { getItemName, isFilledShulker, isNamedBundle, parseShulkerContents } from './item-names.js';

/**
 * Item types whose variant is not present in the shop data. Without a custom
 * name or enchantments, two stacks of these can be completely different items.
 */
const UNIDENTIFIABLE_TYPES: ReadonlySet<string> = new Set([
    'POTION',
    'SPLASH_POTION',
    'LINGERING_POTION',
    'TIPPED_ARROW',
    'WRITTEN_BOOK',
    'ENCHANTED_BOOK',
    'SUSPICIOUS_STEW',
    'FILLED_MAP',
    'GOAT_HORN',
    'TROPICAL_FISH_BUCKET',
    'AXOLOTL_BUCKET',
]);

/** One priced component of an item stack */
export interface ItemComponent {
    /** Valuation name (display name plus enchantment signature) */
    readonly name: string;
    /** Number of units of this component */
    readonly amount: number;
}

function enchantSignature(item: Readonly<Item>): string {
    const entries = Object.entries(item.enchant ?? {})
        .filter(([key, level]) => typeof level === 'number' && !isCosmeticEnchant(item.type, key));
    if (entries.length === 0) { return ''; }
    const parts = entries
        .map(([key, level]) => `${key.replace('minecraft:', '').replaceAll('_', ' ').toLowerCase()} ${level}`)
        .toSorted((a, b) => a.localeCompare(b));
    return ` [${parts.join(', ')}]`;
}

/**
 * Get the name an item is priced under, or undefined if it cannot be priced.
 * Named bundles cannot: their worth is their contents, which the shop data
 * doesn't list. A renamed item is priced as itself ({@link getItemName}),
 * never as the item it is named after.
 *
 * @param item - Item to identify
 * @returns Valuation name, e.g. "Diamond pickaxe [efficiency 5, unbreaking 3]"
 *
 * @example
 * getValuationName({ type: 'DIAMOND', name: '', amount: 1 })            // 'Diamond'
 * getValuationName({ type: 'DIRT', name: 'Diamond', amount: 1 })        // 'Dirt “Diamond”'
 * getValuationName({ type: 'POTION', name: '', amount: 1 })             // undefined
 * getValuationName({ type: 'BUNDLE', name: 'Coca-Cola', amount: 1 })    // undefined
 * getValuationName({ type: 'IRON_SWORD', name: '', amount: 1, enchant: { sharpness: 2 } }) // 'Iron sword [sharpness 2]'
 */
export function getValuationName(item: Readonly<Item>): string | undefined {
    const signature = enchantSignature(item);
    if (UNIDENTIFIABLE_TYPES.has(item.type.replace('minecraft:', '').toUpperCase()) && !signature && !item.name) {
        return undefined;
    }
    if (isNamedBundle(item)) { return undefined; }
    return getItemName(item) + signature;
}

/**
 * Express an amount in base units when the item is a block that crafts back
 * into its base, so "1 Diamond block" and "9 Diamond" are the same thing
 * everywhere prices are compared (ADR-019). One-way recipes (quartz) are kept.
 *
 * @param name - Valuation name
 * @param amount - Number of units
 * @param conversions - Block conversions (valuation settings)
 * @returns The same quantity in base units
 *
 * @example
 * toBaseUnit('Diamond block', 2, conversions) // { name: 'Diamond', amount: 18 }
 * toBaseUnit('Quartz block', 1, conversions)  // { name: 'Quartz block', amount: 1 }
 */
export function toBaseUnit(name: string, amount: number, conversions: Readonly<BlockConversions>): ItemComponent {
    const conversion = conversions[name.toLowerCase()];
    if (!conversion || conversion.reversible === false) { return { name, amount }; }
    const base = conversion.base.toLowerCase();
    return { name: base.charAt(0).toUpperCase() + base.slice(1), amount: amount * conversion.multiplier };
}

/**
 * Break an item stack into priced components, in base units. A filled shulker
 * box becomes its contents (multiplied by the number of boxes).
 *
 * @param item - Item stack to break down
 * @param conversions - Block conversions (valuation settings)
 * @returns Components, or undefined if any part cannot be priced
 *
 * @example
 * getItemComponents({ type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x SAND'] }, conversions)
 * // [{ name: 'Sand', amount: 64 }]
 */
export function getItemComponents(item: Readonly<Item>, conversions: Readonly<BlockConversions>): readonly ItemComponent[] | undefined {
    if (isFilledShulker(item)) {
        const contents = parseShulkerContents(item.lore ?? []).items;
        if (contents.length === 0) { return undefined; }
        const merged = new Map<string, ItemComponent>();
        for (const content of contents) {
            const component = toBaseUnit(content.name, content.total * item.amount, conversions);
            const key = component.name.toLowerCase();
            merged.set(key, { name: component.name, amount: (merged.get(key)?.amount ?? 0) + component.amount });
        }
        return [...merged.values()];
    }
    const name = getValuationName(item);
    return name === undefined ? undefined : [toBaseUnit(name, item.amount, conversions)];
}

/**
 * The one priced component of an item stack
 * @param item - Item stack
 * @param conversions - Block conversions (valuation settings)
 * @returns Its component, or undefined when it has none or several (a mixed shulker box)
 */
export function getSingleComponent(item: Readonly<Item>, conversions: Readonly<BlockConversions>): ItemComponent | undefined {
    const components = getItemComponents(item, conversions);
    return components?.length === 1 ? components[0] : undefined;
}

/**
 * Build the key for a (result, cost) currency pair.
 *
 * @param resultName - Valuation name of the item received
 * @param costName - Valuation name of the item paid
 * @returns Case-insensitive pair key
 */
export function getPairKey(resultName: string, costName: string): string {
    return `${resultName.toLowerCase()}|${costName.toLowerCase()}`;
}

/** A single-cost trade's lot: units received and paid per use, as valuation names */
export interface PairLot {
    readonly resultName: string;
    readonly resultAmount: number;
    readonly costName: string;
    readonly costAmount: number;
    /** Cost units paid per result unit */
    readonly price: number;
}

/**
 * Get a single-cost trade's price per result unit and the pair it belongs to.
 *
 * @param trade - Processed trade
 * @param conversions - Block conversions (valuation settings)
 * @returns Pair names, lot sizes and per-unit price, or undefined for two-item
 *          costs, mixed shulker boxes, or unidentifiable items
 */
export function getPairPrice(trade: Readonly<Trade>, conversions: Readonly<BlockConversions>): PairLot | undefined {
    if (trade.item2) { return undefined; }
    const result = getSingleComponent(trade.resultItem, conversions);
    const cost = getSingleComponent(trade.item1, conversions);
    if (!result || !cost || result.amount <= 0) { return undefined; }
    return {
        resultName: result.name,
        resultAmount: result.amount,
        costName: cost.name,
        costAmount: cost.amount,
        price: cost.amount / result.amount,
    };
}
