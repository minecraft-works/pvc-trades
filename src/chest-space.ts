/**
 * Chest space (ADR-038)
 *
 * The feed has no free space per shop, only each trade's stock: how often the
 * shop can still hand out its item. Stock × amount is therefore the least the
 * shop's container holds of that item. When the items a shop sells already
 * fill every slot of the largest container, there is no room for the payment
 * and the game refuses the trade ("This shop does not have enough storage
 * space"). Payments a shop does not sell back are not in the feed, so this
 * finds full chests but can never prove a chest has room. It can still tell
 * how many payments the room left can take at most (`getUsesThatFit()`).
 *
 * @module chest-space
 */

import { isAdminShop } from './search/shop-filter.js';
import type { Item, Recipe, Shop } from './types.js';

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
 * getMinimumSlots(trader); // 54
 */
export function getMinimumSlots(shop: Readonly<Pick<Shop, 'recipes'>>): number {
    return countSlots(getHeldPiles(shop));
}

interface Pile {
    readonly type: string;
    readonly count: number;
}

function getHeldPiles(shop: Readonly<Pick<Shop, 'recipes'>>): ReadonlyMap<string, Pile> {
    const held = new Map<string, Pile>();
    for (const recipe of shop.recipes) {
        const key = getStackKey(recipe.resultItem);
        const count = recipe.stock * recipe.resultItem.amount;
        if (count > (held.get(key)?.count ?? 0)) { held.set(key, { type: recipe.resultItem.type, count }); }
    }
    return held;
}

function countSlots(piles: ReadonlyMap<string, Pile>): number {
    let slots = 0;
    for (const { type, count } of piles.values()) { slots += Math.ceil(count / getMaxStackSize(type)); }
    return slots;
}

/**
 * What one use of a recipe adds to (or, sold, takes from) each pile of the chest
 * @param recipe - The recipe
 * @returns Change per pile: positive for what it is paid, negative for what it sells
 */
function getUseDeltas(recipe: Readonly<Recipe>): ReadonlyMap<string, Pile> {
    const deltas = new Map<string, Pile>();
    const add = (item: Readonly<Item>, sign: number): void => {
        const key = getStackKey(item);
        deltas.set(key, { type: item.type, count: (deltas.get(key)?.count ?? 0) + sign * item.amount });
    };
    add(recipe.resultItem, -1);
    for (const paid of [recipe.item1, recipe.item2]) { if (paid) { add(paid, 1); } }
    return deltas;
}

/**
 * The slots the chest needs after `uses` trades of a recipe: what it sells shrinks, what it is paid grows
 * @param piles - What the chest holds
 * @param deltas - What one use adds to each pile
 * @param uses - Trades made
 * @returns Slots
 */
function slotsAfter(piles: ReadonlyMap<string, Pile>, deltas: ReadonlyMap<string, Pile>, uses: number): number {
    const after = new Map(piles);
    for (const [key, { type, count }] of deltas) {
        after.set(key, { type, count: Math.max(0, (after.get(key)?.count ?? 0) + count * uses) });
    }
    return countSlots(after);
}

/**
 * The trades after which a pile needs another slot: the only moments the
 * chest can run out of room as the recipe is used again and again
 * @param piles - What the chest holds
 * @param deltas - What one use adds to each pile
 * @param stock - How many uses the shop offers
 * @returns Use counts, ascending, from 1
 */
function getSlotCrossings(piles: ReadonlyMap<string, Pile>, deltas: ReadonlyMap<string, Pile>, stock: number): readonly number[] {
    const crossings = new Set<number>([1]);
    for (const [key, { type, count: perUse }] of deltas) {
        if (perUse <= 0) { continue; }
        const held = piles.get(key)?.count ?? 0;
        const size = getMaxStackSize(type);
        for (let slots = Math.ceil(held / size); slots * size < held + perUse * stock; slots++) {
            const uses = Math.floor((slots * size - held) / perUse) + 1;
            if (uses >= 1 && uses <= stock) { crossings.add(uses); }
        }
    }
    return [...crossings].toSorted((a, b) => a - b);
}

/**
 * How often a recipe can still be traded, one after the other, before the
 * chest has no room for the payment: the game then refuses with "not enough
 * storage space". Only what the feed shows is counted (see the module note),
 * so the real number can be lower, never higher.
 * @param shop - Shop from the feed
 * @param recipe - One of its recipes
 * @returns Uses, from 0 (no room even for one payment) up to the recipe's stock
 *
 * @example
 * // 53 of 54 slots held: a free slot and a last stack's spare room take the payments
 * getUsesThatFit(exchange, sellDiamondForElevenBlocks); // 6
 */
export function getUsesThatFit(shop: Readonly<Pick<Shop, 'shopOwner' | 'recipes'>>, recipe: Readonly<Recipe>): number {
    if (isAdminShop(shop) || recipe.stock <= 0) { return recipe.stock; }
    const piles = getHeldPiles(shop);
    const deltas = getUseDeltas(recipe);
    for (const uses of getSlotCrossings(piles, deltas, recipe.stock)) {
        if (slotsAfter(piles, deltas, uses) > CHEST_SLOTS) { return uses - 1; }
    }
    return recipe.stock;
}

/**
 * Whether a shop's chest is full: what it sells fills every slot of the
 * largest container. Admin shops report placeholder stock and are never full.
 * @param shop - Shop from the feed
 * @returns True when the game will refuse its trades for lack of space
 *
 * @example
 * isChestFull({ shopOwner: 'Trader', recipes: [...] }); // true
 */
export function isChestFull(shop: Readonly<Pick<Shop, 'shopOwner' | 'recipes'>>): boolean {
    return !isAdminShop(shop) && getMinimumSlots(shop) >= CHEST_SLOTS;
}
