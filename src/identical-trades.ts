/**
 * Identical trades in one shop (ADR-045)
 *
 * A shop sometimes lists the same trade more than once. Those listings hand
 * out the same stack and so draw on one pile (as in chest-space.ts): they are
 * one trade, with the stock of the pile. They only count as the same when the
 * feed fully describes their items: a potion, written book or map art looks
 * the same in the feed whatever it holds, so such listings stay apart.
 *
 * @module identical-trades
 */

import type { Item, Recipe } from './types.js';

// Minecraft facts rather than tunable thresholds, kept here because everything in
// src/constants/thresholds.ts lands in the initial bundle and only the shop data pipeline needs them
/**
 * Items whose differences (effect, contents, variant, pattern, colour, skin, map)
 * the feed leaves out, so two listings that look alike may be different items
 */
const UNDESCRIBED_TYPES: ReadonlySet<string> = new Set([
    'POTION', 'SPLASH_POTION', 'LINGERING_POTION', 'TIPPED_ARROW', 'SUSPICIOUS_STEW', 'OMINOUS_BOTTLE',
    'WRITTEN_BOOK', 'FILLED_MAP', 'GOAT_HORN', 'AXOLOTL_BUCKET', 'TROPICAL_FISH_BUCKET', 'FIREWORK_ROCKET',
    'FIREWORK_STAR', 'DECORATED_POT', 'PLAYER_HEAD', 'WOLF_ARMOR', 'SHIELD',
]);
/** Endings of undescribed types: banners (patterns) and bundles (contents) */
const UNDESCRIBED_ENDINGS: readonly string[] = ['_BANNER', 'BUNDLE'];
/** Leather armour (`LEATHER_BOOTS`, …, not `LEATHER` itself): its dye colour is not in the feed */
const LEATHER_PREFIX = 'LEATHER_';
/** A stack in a filled shulker box's lore: `- 64x DIAMOND`, or its name when it has one */
const SHULKER_CONTENT_LINE: Readonly<RegExp> = /^-\s*\d+x\s(?<item>.+)$/i;
/** An item type rather than a name */
const ITEM_TYPE: Readonly<RegExp> = /^[A-Z\d_]+$/;

/**
 * Whether listings of an item type that look alike in the feed may be different items
 * @param type - Item type, e.g. `POTION`
 * @param enchanted - The feed lists the item's enchantments
 * @returns True when the feed cannot tell its variants apart
 */
function isUndescribedType(type: string, enchanted: boolean): boolean {
    if (type === 'ENCHANTED_BOOK') { return !enchanted; }
    return UNDESCRIBED_TYPES.has(type) || type.startsWith(LEATHER_PREFIX) || UNDESCRIBED_ENDINGS.some(ending => type.endsWith(ending));
}

/**
 * Whether the feed describes an item fully, so two listings of it that look
 * alike are the same item. A filled shulker box lists only the type or name of
 * each stack in it, so it is described when every stack is a described type.
 * @param item - Item from the feed
 * @returns False for items the feed cannot tell apart (potions, maps, books without enchantments, …)
 *
 * @example
 * isFullyDescribed({ type: 'POTION', name: '', amount: 1 }); // false
 */
export function isFullyDescribed(item: Readonly<Item>): boolean {
    const type = item.type.replace('minecraft:', '').toUpperCase();
    if (isUndescribedType(type, Object.keys(item.enchant ?? {}).length > 0)) { return false; }
    if (!type.endsWith('SHULKER_BOX')) { return true; }
    for (const line of item.lore ?? []) {
        const content = SHULKER_CONTENT_LINE.exec(line)?.groups?.['item']?.trim();
        // A named stack's type is unknown; enchantments of what is inside are never listed
        if (content !== undefined && (!ITEM_TYPE.test(content) || isUndescribedType(content, false))) { return false; }
    }
    return true;
}

/**
 * Everything the feed tells of an item, in a fixed order
 * @param item - Item from the feed
 * @returns Type, name, amount, enchantments (sorted) and lore
 */
function itemIdentity(item: Readonly<Item> | undefined): unknown {
    if (!item) { return undefined; }
    const enchant = Object.entries(item.enchant ?? {}).toSorted(([a], [b]) => a.localeCompare(b));
    return [item.type, item.name, item.amount, enchant, item.lore ?? []];
}

/**
 * Item types and amounts of a trade: identical trades share it
 * @param recipe - Trade from the feed
 * @returns Key
 */
function roughKey(recipe: Readonly<Recipe>): string {
    const { resultItem, item1, item2 } = recipe;
    return `${resultItem.type} ${resultItem.amount} ${item1.type} ${item1.amount} ${item2?.type ?? ''} ${item2?.amount ?? ''}`;
}

/**
 * Merge the identical trades of one shop: same items (type, name, amount,
 * enchantments, lore) for the same payment, all of them fully described by the
 * feed. They draw on one pile, so the trade kept is the one with the highest
 * stock (never the sum), the first listed of those, at the place of the first
 * listing. Trades that can't be told apart (potions, maps, …) stay as listed.
 * @param recipes - Trades of one shop, in feed order
 * @returns The trades with each group of identical ones as one; the same array when there are none
 *
 * @example
 * // The same Elytra listed twice, with stock 2 and 1
 * mergeIdenticalRecipes([elytra2, elytra1]); // [elytra2]
 */
export function mergeIdenticalRecipes(recipes: readonly Recipe[]): readonly Recipe[] {
    if (recipes.length < 2) { return recipes; }
    // Most trades share not even their item types and amounts with another: only the rest is looked at closely
    const roughCounts = new Map<string, number>();
    const roughKeys = recipes.map((recipe) => {
        const key = roughKey(recipe);
        roughCounts.set(key, (roughCounts.get(key) ?? 0) + 1);
        return key;
    });
    if (roughCounts.size === recipes.length) { return recipes; }

    const merged: Recipe[] = [];
    const indexByIdentity = new Map<string, number>();
    for (const [position, recipe] of recipes.entries()) {
        const items = [recipe.resultItem, recipe.item1, recipe.item2];
        if (roughCounts.get(roughKeys[position] ?? '') === 1 || !items.every(item => item === undefined || isFullyDescribed(item))) {
            merged.push(recipe);
            continue;
        }
        const identity = JSON.stringify(items.map(item => itemIdentity(item)));
        const index = indexByIdentity.get(identity);
        const kept = index === undefined ? undefined : merged[index];
        if (index === undefined || kept === undefined) {
            indexByIdentity.set(identity, merged.length);
            merged.push(recipe);
        } else if (recipe.stock > kept.stock) {
            merged[index] = recipe;
        }
    }
    return merged.length === recipes.length ? recipes : merged;
}
