/**
 * Chest space (ADR-038)
 *
 * The feed has no free space per shop, only each trade's stock: how often the
 * shop can still hand out its item. Stock × amount is therefore the least the
 * shop's container holds of that item. When the items a shop sells already
 * fill every slot of the largest container, there is no room for the payment
 * and the game refuses the trade ("This shop does not have enough storage
 * space"). Payments a shop does not sell back are not in the feed, so this
 * finds full chests but can never prove a chest has room.
 *
 * @module chest-space
 */

import { isAdminShop } from './search/shop-filter.js';
import type { Item, Shop } from './types.js';

// Minecraft facts rather than tunable thresholds, kept here because everything in
// src/constants/thresholds.ts lands in the initial bundle and only the shop data pipeline needs them
/** Slots of the largest container a shop can use, a double chest; no player shop in the feed holds more */
const CHEST_SLOTS = 54;
/** Items that do not stack. Wrongly calling an item stackable only misses a full chest, never invents one */
const UNSTACKABLE: ReadonlySet<string> = new Set([
    'ELYTRA', 'TOTEM_OF_UNDYING', 'ENCHANTED_BOOK', 'POTION', 'SPLASH_POTION', 'LINGERING_POTION', 'BOW', 'CROSSBOW',
    'TRIDENT', 'SHIELD', 'MACE', 'SADDLE', 'SPYGLASS', 'FISHING_ROD', 'SHEARS', 'FLINT_AND_STEEL', 'CAKE', 'WOLF_ARMOR',
    'BRUSH', 'GOAT_HORN', 'WRITABLE_BOOK', 'KNOWLEDGE_BOOK',
]);
/** Endings of unstackable item types: tools, armour, filled buckets, boats, minecarts, shulker boxes, beds, … */
const UNSTACKABLE_ENDINGS: readonly string[] = [
    '_SWORD', '_PICKAXE', '_AXE', '_SHOVEL', '_HOE', '_HELMET', '_CHESTPLATE', '_LEGGINGS', '_BOOTS', '_HORSE_ARMOR',
    '_BUCKET', '_BOAT', '_RAFT', 'MINECART', 'SHULKER_BOX', '_BED', '_ON_A_STICK', '_STEW', '_SOUP', 'BUNDLE',
];
/** Items that stack to 16 */
const STACKS_OF_16: ReadonlySet<string> = new Set([
    'ENDER_PEARL', 'EGG', 'BLUE_EGG', 'BROWN_EGG', 'SNOWBALL', 'BUCKET', 'HONEY_BOTTLE', 'ARMOR_STAND', 'WRITTEN_BOOK',
]);
const STACK_OF_16_ENDINGS: readonly string[] = ['_SIGN', '_BANNER'];
const FULL_STACK = 64;
const SMALL_STACK = 16;

/**
 * How many of an item fit in one slot
 * @param type - Item type from the feed, e.g. `DIAMOND`
 * @returns 1, 16 or 64
 *
 * @example
 * getMaxStackSize('ENDER_PEARL'); // 16
 */
export function getMaxStackSize(type: string): number {
    const endsWithAny = (endings: readonly string[]): boolean => endings.some(ending => type.endsWith(ending));
    if (UNSTACKABLE.has(type) || type.startsWith('MUSIC_DISC_') || endsWithAny(UNSTACKABLE_ENDINGS)) { return 1; }
    return STACKS_OF_16.has(type) || endsWithAny(STACK_OF_16_ENDINGS) ? SMALL_STACK : FULL_STACK;
}

/**
 * Items only stack with identical items: same type, name, enchantments and lore.
 * Trades of a shop that hand out the same stack draw on one pile (the bulk
 * buy planner shares their stock by it, ADR-041).
 * @param item - Item from the feed
 * @returns Identity of the item's stacks
 */
export function getStackKey(item: Readonly<Item>): string {
    return JSON.stringify([item.type, item.name, item.enchant ?? {}, item.lore ?? []]);
}

/**
 * The fewest slots the items a shop sells can take. Trades of the same item
 * draw on one pile, so each item counts once, at its largest stock × amount.
 * @param shop - Shop from the feed
 * @returns Slots, a lower bound
 *
 * @example
 * // 1582 diamonds and 1840 emerald blocks: 25 + 29 slots
 * getMinimumSlots(larryy); // 54
 */
export function getMinimumSlots(shop: Readonly<Pick<Shop, 'recipes'>>): number {
    const held = new Map<string, { readonly type: string; readonly count: number }>();
    for (const recipe of shop.recipes) {
        const key = getStackKey(recipe.resultItem);
        const count = recipe.stock * recipe.resultItem.amount;
        if (count > (held.get(key)?.count ?? 0)) { held.set(key, { type: recipe.resultItem.type, count }); }
    }
    let slots = 0;
    for (const { type, count } of held.values()) { slots += Math.ceil(count / getMaxStackSize(type)); }
    return slots;
}

/**
 * Whether a shop's chest is full: what it sells fills every slot of the
 * largest container. Admin shops report placeholder stock and are never full.
 * @param shop - Shop from the feed
 * @returns True when the game will refuse its trades for lack of space
 *
 * @example
 * isChestFull({ shopOwner: 'Larryy', recipes: [...] }); // true
 */
export function isChestFull(shop: Readonly<Pick<Shop, 'shopOwner' | 'recipes'>>): boolean {
    return !isAdminShop(shop) && getMinimumSlots(shop) >= CHEST_SLOTS;
}
