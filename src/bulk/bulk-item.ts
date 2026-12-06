/**
 * Items for the bulk buy planner (ADR-041): which item a trade sells, as a
 * need can name it, and the amounts a need is typed in (items, stacks,
 * shulker boxes). Pure.
 *
 * An item is named by its valuation name (valuation/item-identity.ts): the
 * display name, which includes a name the seller gave it, plus the
 * enchantments that are not only cosmetic. A Minecraft item id
 * (`minecraft:oak_log`) names the same item as its display name ("Oak log"),
 * so a schematic's material list can be planned with the same API.
 *
 * @module bulk/bulk-item
 */

import { getMaxStackSize } from '../chest-space.js';
import type { Trade } from '../types.js';
import { getValuationName, isFilledShulker, parseShulkerContents } from '../valuation/item-identity.js';

/** Slots of a shulker box: a Minecraft fact, kept here so the initial bundle doesn't carry it */
export const SHULKER_BOX_SLOTS = 27;

/** An item to buy in bulk */
export interface BulkItem {
    /** Valuation name, e.g. "Diamond", "Vote diamond" or "Diamond pickaxe [efficiency 5]" */
    readonly name: string;
    /** Item type, for its stack size, e.g. `DIAMOND` */
    readonly type: string;
}

/** The units an amount can be typed in */
export type AmountUnit = 'items' | 'stacks' | 'shulkers';

/**
 * Key that matches an item named either way: by display or valuation name
 * ("Oak log", "Diamond pickaxe [efficiency 5]") or by Minecraft item id
 * (`minecraft:oak_log`, `OAK_LOG`)
 * @param name - Item name or id
 * @returns Lowercase name with single spaces
 *
 * @example
 * toItemKey('minecraft:oak_log'); // 'oak log'
 * toItemKey('Oak  Log');          // 'oak log'
 */
export function toItemKey(name: string): string {
    return name.trim().replace(/^minecraft:/i, '').replaceAll('_', ' ').replaceAll(/\s+/g, ' ').toLowerCase();
}

/**
 * The item a trade sells, as a need names it: a filled shulker box with one
 * kind of contents sells its contents
 * @param trade - Trade
 * @returns The item, or undefined when it cannot be named exactly (mixed
 *          shulker boxes, named bundles, potions and books without a name)
 *
 * @example
 * getBulkItem(trade); // { name: 'Diamond', type: 'DIAMOND' } for a shulker box of 1728 diamonds
 */
export function getBulkItem(trade: Readonly<Pick<Trade, 'resultItem'>>): BulkItem | undefined {
    const item = trade.resultItem;
    if (isFilledShulker(item)) {
        const contents = parseShulkerContents(item.lore ?? []).items;
        const [only] = contents;
        if (contents.length !== 1 || !only) { return undefined; }
        const type = only.key.toUpperCase().replaceAll(' ', '_');
        const name = getValuationName({ type, name: '', amount: 1 });
        return name === undefined ? undefined : { name, type };
    }
    const name = getValuationName(item);
    return name === undefined ? undefined : { name, type: item.type.replace(/^minecraft:/i, '').toUpperCase() };
}

/**
 * How many items an amount in a unit is
 * @param amount - Amount typed
 * @param unit - Its unit
 * @param type - Item type, for the stack size (`getMaxStackSize`)
 * @returns Number of items; 0 for anything but a positive whole amount
 *
 * @example
 * toItemCount(2, 'stacks', 'DIAMOND');        // 128
 * toItemCount(1, 'shulkers', 'ENDER_PEARL'); // 432
 */
export function toItemCount(amount: number, unit: AmountUnit, type: string): number {
    if (!Number.isSafeInteger(amount) || amount <= 0) { return 0; }
    const stack = getMaxStackSize(type);
    if (unit === 'stacks') { return amount * stack; }
    if (unit === 'shulkers') { return amount * stack * SHULKER_BOX_SLOTS; }
    return amount;
}
