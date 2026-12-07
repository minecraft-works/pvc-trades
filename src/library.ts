/**
 * Trade processing: turns raw shop recipes into normalised trades (mapping
 * rules, shulker contents, location). Pure functions without DOM
 * dependencies. Search matching lives in src/search (text-match.ts,
 * trade-filter.ts, sort-results.ts) and cost descriptions in trade-cost.ts;
 * import from those directly.
 *
 * @module library
 */

import { describeEnchantments } from './enchantments.js';
import { formatName } from './formatting.js';
import { getItemFacts } from './item-facts.js';
import {
    type Coordinates,
    type Item,
    type MappingRule,
    type Recipe,
    type Shop,
    type ShulkerItem,
    type Trade,
} from './types.js';
import { getItemLabel, getItemStackNames, getRenamedLabel, getTypeName, isBundle, parseShulkerContents } from './valuation/item-identity.js';

// ============================================================================
// Item Mapping
// ============================================================================

/**
 * Check if item enchantments match the required enchantments from a mapping rule.
 * Item may have extra enchants, but must have all required ones at correct levels.
 * 
 * @param itemEnchants - Enchantments on the item
 * @param ruleEnchants - Required enchantments from mapping rule
 * @returns true if all required enchants match
 * 
 * @example
 * enchantsMatch({ efficiency: 5, unbreaking: 3 }, { efficiency: 5 }) // true
 * enchantsMatch({ efficiency: 4 }, { efficiency: 5 })                // false
 */
export function enchantsMatch(
    itemEnchants: Readonly<Record<string, number>> | undefined,
    ruleEnchants: Readonly<Record<string, number>> | undefined
): boolean {
    if (!itemEnchants || !ruleEnchants) { return false; }
    for (const [key, value] of Object.entries(ruleEnchants)) {
        if (itemEnchants[key] !== value) { return false; }
    }
    return true;
}

/**
 * Apply custom mapping rules to transform item types.
 * Used for special items like vote certificates or custom enchants.
 * Returns a new Item if a rule matches; returns the original if no rule matches;
 * returns undefined if item is undefined.
 *
 * @param item - The item to check against mapping rules (may be undefined)
 * @param mappingRules - Array of mapping rules to check
 * @returns Mapped item (new object if rule matched), original item, or undefined
 *
 * @example
 * const item = { type: 'PAPER', name: '50 Votes Certificate', amount: 1 };
 * const mapped = applyMapping(item, mappingRules);
 * // mapped?.type might now be 'Vote Certificate'
 */
export function applyMapping(item: Item | undefined, mappingRules: readonly MappingRule[]): Item | undefined {
    if (!item) { return undefined; }
    const type = item.type.replace('minecraft:', '').toUpperCase();

    for (const rule of mappingRules) {
        const matchesType = rule.item === type;
        const matchesName = !rule.originalName || item.name === rule.originalName;
        const matchesEnchant = !rule.enchant || enchantsMatch(item.enchant, rule.enchant);

        if (matchesType && matchesName && matchesEnchant) {
            return { ...item, type: rule.customName, name: '' };
        }
    }
    return item;
}

// ============================================================================
// Location & Distance Functions
// ============================================================================

/**
 * Parse a location string into coordinates.
 * 
 * @param location - Comma-separated coordinate string "x, y, z"
 * @returns Coordinates object with x, y, z
 * 
 * @example
 * parseLocation('100, 64, -200') // { x: 100, y: 64, z: -200 }
 */
export function parseLocation(location: string): Readonly<Coordinates> {
    const coords = location.split(', ');
    return {
        x: Number.parseFloat(coords[0] ?? '0') || 0,
        y: Number.parseFloat(coords[1] ?? '0') || 0,
        z: Number.parseFloat(coords[2] ?? '0') || 0
    };
}

// ============================================================================
// Trade Processing
// ============================================================================

/**
 * Process a raw shop recipe into a normalized Trade object.
 * Applies mapping rules and handles shulker box contents.
 * 
 * @param recipe - Raw recipe from shop data
 * @param shop - Shop containing the recipe (for location/world)
 * @param mappingRules - Custom item mapping rules
 * @returns Normalized Trade object
 * 
 * @example
 * const trade = processTrade(recipe, shop, mappingRules);
 * console.log(trade.resultName, trade.costName, trade.x, trade.z);
 */
export function processTrade(recipe: Readonly<Recipe>, shop: Readonly<Shop>, mappingRules: readonly MappingRule[]): Readonly<Trade> {
    const { x, y, z } = parseLocation(shop.location);
    const world = shop.world.replace('minecraft:', '');

    const resultItem = applyMapping(recipe.resultItem, mappingRules) ?? recipe.resultItem;
    const item1 = applyMapping(recipe.item1, mappingRules) ?? recipe.item1;
    const item2 = recipe.item2 ? applyMapping(recipe.item2, mappingRules) ?? recipe.item2 : undefined;

    const lore = resultItem.lore ?? [];
    let resultName: string;
    let resultAmount: number;
    let isShulker = false;
    let shulkerItems: readonly ShulkerItem[] | undefined;

    if (lore.length > 0 && resultItem.type.includes('SHULKER')) {
        const parsed = parseShulkerContents(lore);
        resultName = parsed.defaultName;
        resultAmount = parsed.defaultTotal;
        shulkerItems = parsed.items;
        isShulker = true;
    } else {
        // A named bundle shows as a bundle, with its name as the label
        resultName = isBundle(resultItem) ? getTypeName(resultItem) : formatName(resultItem);
        resultAmount = resultItem.amount;
    }

    const costName = formatName(item1) + (item2 ? ' ' + formatName(item2) : '');
    const displayStock = isShulker ? recipe.stock * resultAmount : recipe.stock;
    // Searchable cost text also covers shulker contents ("cobblestone" finds a shulker of it)
    const costNames = [item1, item2].flatMap(item => (item ? getItemStackNames(item) : []));
    const { resultLabel, resultTypeName } = getResultNaming(resultItem);

    return {
        stock: recipe.stock,
        resultText: [resultName, resultLabel, resultTypeName].filter(Boolean).join(' ').toLowerCase(),
        costText: costNames.join(' ').toLowerCase(),
        item1,
        item2,
        resultItem,
        x, y, z, world,
        displayStock,
        loreText: getItemFacts(resultItem).searchText,
        ...getTradeEnchantments(resultItem, [item1, item2]),
        shulkerItems,
        resultName,
        resultAmount,
        resultLabel,
        ...(resultTypeName !== undefined && { resultTypeName }),
        costName,
        ...getShopIdentity(shop)
    };
}

/**
 * The seller's name on the sold item, and the type a renamed item is shown
 * as: dirt named "Diamond" shows as Dirt “Diamond”, though its `resultName`
 * (in the trade key) stays "Diamond" (ADR-018)
 * @param resultItem - Item sold
 * @returns The label, and the type of a renamed item
 */
function getResultNaming(resultItem: Readonly<Item>): Pick<Trade, 'resultLabel' | 'resultTypeName'> {
    const renamed = isBundle(resultItem) ? undefined : getRenamedLabel(resultItem);
    if (renamed === undefined) { return { resultLabel: getItemLabel(resultItem), resultTypeName: undefined }; }
    return { resultLabel: renamed, resultTypeName: getTypeName(resultItem) };
}

/**
 * The real enchantments of both sides of a trade, labelled for the table and the search
 * @param resultItem - Item sold
 * @param costItems - Items paid
 * @returns The trade's enchantment fields, undefined where there are none
 */
function getTradeEnchantments(resultItem: Readonly<Item>, costItems: readonly (Item | undefined)[]): Pick<Trade, 'enchantments' | 'costEnchantments'> {
    const enchantments = describeEnchantments([resultItem]);
    const costEnchantments = describeEnchantments(costItems);
    return {
        enchantments: enchantments.length > 0 ? enchantments : undefined,
        costEnchantments: costEnchantments.length > 0 ? costEnchantments : undefined,
    };
}

/**
 * Trimmed shop name and owner, undefined when missing or blank
 * @param shop - Raw shop
 * @returns Shop name and owner
 */
function getShopIdentity(shop: Readonly<Shop>): Pick<Trade, 'shopName' | 'shopOwner'> {
    const shopName = shop.shopName?.trim();
    const shopOwner = shop.shopOwner?.trim();
    return { shopName: shopName === '' ? undefined : shopName, shopOwner: shopOwner === '' ? undefined : shopOwner };
}

/**
 * Whether a trade can be made now, so that it counts in prices: in stock and
 * with room in the chest for the payment (ADR-038, `chest-space.ts`)
 * @param trade - Processed trade
 * @returns True when it counts
 *
 * @example
 * isTradable({ stock: 3, chestFull: true }); // false
 */
export function isTradable(trade: Readonly<Pick<Trade, 'stock' | 'chestFull'>>): boolean {
    return trade.stock > 0 && trade.chestFull !== true;
}
