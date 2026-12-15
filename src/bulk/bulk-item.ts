/**
 * Items for the bulk buy planner (ADR-041): which item a trade sells, as a
 * need can name it, and the amounts a need is typed in (items, stacks,
 * shulker boxes). Pure.
 *
 * A plain item (no seller's name, lore or enchantment) is named by its type:
 * its valuation name (valuation/item-identity.ts) or Minecraft item id
 * (`minecraft:oak_log` names the same item as "Oak log"), so a schematic's
 * material list can be planned with the same API. Its block and an unnamed
 * shulker box of it count too, in base units. Any other stack is only
 * matched by its exact stack ({@link getSoldStack}): a name can be given to
 * anything, so it never stands for the item it reads as.
 *
 * @module bulk/bulk-item
 */

import { getMaxStackSize } from '../chest-space.js';
import { withoutFormatCodes } from '../item-facts.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { getValuationName, toBaseUnit } from '../valuation/item-identity.js';
import { getItemLabel, isFilledShulker, isShulkerContentLine, parseShulkerContents } from '../valuation/item-names.js';

/** Slots of a shulker box: a Minecraft fact, kept here so the initial bundle doesn't carry it */
const SHULKER_BOX_SLOTS = 27;

/** The largest amount the dialog takes, in any unit: four digits fit its field */
export const MAX_BULK_AMOUNT = 9999;

/** An item to buy in bulk */
export interface BulkItem {
    /** Valuation name, e.g. "Diamond", "Vote diamond" or "Diamond pickaxe [efficiency 5]" */
    readonly name: string;
    /** Item type, for its stack size, e.g. `DIAMOND` */
    readonly type: string;
    /** For an item that is not plain (named, lore or enchantments): its exact stack, {@link SoldStack.stack} */
    readonly stack?: string | undefined;
}

/** What a trade hands out, as the planner tells items apart */
export interface SoldStack {
    /** Identity: the same for every trade that hands out the same thing */
    readonly key: string;
    /** Valuation name, in base units for a plain item ("Diamond" for a Diamond block) */
    readonly name: string;
    /** Units one purchase gives: base units for a plain item, else the stack's amount */
    readonly units: number;
    /** The exact stack of an item that is not plain; undefined for a plain item */
    readonly stack: string | undefined;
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
 * Key of a plain item by name, in base units: what a need names and what a
 * plain stack of it, its block or a shulker box of it hands out
 * @param name - Display or valuation name, or Minecraft id
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Key, e.g. "item:diamond" for "Diamond block"
 */
export function toPlainKey(name: string, blockConversions: Readonly<BlockConversions>): string {
    return `item:${toItemKey(toBaseUnit(toItemKey(name), 1, blockConversions).name)}`;
}

const normalizeType = (type: string): string => type.replace(/^minecraft:/i, '').toUpperCase();

/**
 * Whether a stack is the plain item: no name, lore or enchantment (not
 * even a cosmetic one) that could make it something else
 * @param item - Item stack
 * @returns True for a plain stack
 */
function isPlain(item: Readonly<Item>): boolean {
    return item.name.trim() === '' && (item.lore?.length ?? 0) === 0 && Object.keys(item.enchant ?? {}).length === 0;
}

/**
 * The plain item a stack of a type is, in base units
 * @param type - Item type
 * @param count - Items
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The sold stack, or undefined for a type that cannot be named (potions, books)
 */
function plainStack(type: string, count: number, blockConversions: Readonly<BlockConversions>): SoldStack | undefined {
    const name = getValuationName({ type, name: '', amount: 1 });
    if (name === undefined || count <= 0) { return undefined; }
    const base = toBaseUnit(name, count, blockConversions);
    return { key: toPlainKey(base.name, blockConversions), name: base.name, units: base.amount, stack: undefined };
}

/**
 * What a stack is, as the planner tells items apart. A plain item is named
 * by its type, and counts in base units: a Diamond block is 9 Diamond, and an
 * unnamed shulker box with one kind of contents is those items. Anything
 * else (a seller's name, lore, any enchantment, a named or mixed box) is
 * only ever itself: a dirt named "Diamond" is not a diamond, and a sword
 * with lore is not a plain sword.
 * @param item - Item stack
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The sold stack, or undefined when it cannot be identified (mixed shulker boxes, named bundles, unnamed potions)
 *
 * @example
 * getSoldStack({ type: 'DIAMOND_BLOCK', name: '', amount: 2 }, blockConversions);  // { key: 'item:diamond', name: 'Diamond', units: 18, stack: undefined }
 * getSoldStack({ type: 'DIRT', name: 'Diamond', amount: 1 }, blockConversions);    // { key: 'stack:["DIRT","Diamond",[],[]]', name: 'Dirt “Diamond”', units: 1, stack: … }
 */
export function getSoldStack(item: Readonly<Item>, blockConversions: Readonly<BlockConversions>): SoldStack | undefined {
    if (isFilledShulker(item)) {
        const contents = parseShulkerContents(item.lore ?? []).items;
        const [only] = contents;
        if (contents.length !== 1 || !only) { return undefined; }
        if (isPlainBox(item)) { return plainStack(normalizeType(only.key.replaceAll(' ', '_')), only.total * item.amount, blockConversions); }
    } else if (isPlain(item)) {
        return plainStack(normalizeType(item.type), item.amount, blockConversions);
    }
    return exactStack(item);
}

/**
 * Whether a filled shulker box holds plain items as far as can be told: no
 * label of its own, no enchantment and nothing in its lore but its contents
 * @param item - Filled shulker box
 * @returns True for a plain box
 */
function isPlainBox(item: Readonly<Item>): boolean {
    return getItemLabel(item) === undefined && Object.keys(item.enchant ?? {}).length === 0
        && (item.lore ?? []).every(line => isShulkerContentLine(line));
}

/**
 * A stack that is only itself: type, name, enchantments (in any order) and
 * lore, the name and lore without colour codes (the mapper's admin shops
 * lack them, the players' shops keep them: still the same item)
 * @param item - Item stack that is not plain
 * @returns The sold stack, or undefined when it cannot be priced (named bundles)
 */
function exactStack(item: Readonly<Item>): SoldStack | undefined {
    const name = getValuationName(item);
    if (name === undefined || item.amount <= 0) { return undefined; }
    const enchant = Object.entries(item.enchant ?? {}).toSorted(([a], [b]) => a.localeCompare(b));
    const lore = (item.lore ?? []).map(line => withoutFormatCodes(line));
    const stack = `stack:${JSON.stringify([normalizeType(item.type), withoutFormatCodes(item.name).trim(), enchant, lore])}`;
    return { name, stack, key: stack, units: item.amount };
}

/**
 * The item a trade sells, as a need names it: a plain item by its type (an
 * unnamed shulker box with one kind of contents sells its contents), any
 * other stack exactly ({@link getSoldStack})
 * @param trade - Trade
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The item, or undefined when it cannot be named exactly (mixed
 *          shulker boxes, named bundles, potions and books without a name)
 *
 * @example
 * getBulkItem(trade, blockConversions); // { name: 'Diamond', type: 'DIAMOND' } for a shulker box of 1728 diamonds
 */
export function getBulkItem(trade: Readonly<Pick<Trade, 'resultItem'>>, blockConversions: Readonly<BlockConversions>): BulkItem | undefined {
    return getBulkItemOf(trade.resultItem, blockConversions);
}

/**
 * An item stack as a need names it, sold or paid with: a plain item by its
 * type (an unnamed shulker box with one kind of contents is its contents),
 * any other stack exactly ({@link getSoldStack})
 * @param item - Item stack, e.g. a trade's result or one of its cost items
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The item, or undefined when it cannot be named exactly
 *
 * @example
 * getBulkItemOf({ type: 'DIAMOND_BLOCK', name: '', amount: 1 }, blockConversions); // { name: 'Diamond block', type: 'DIAMOND_BLOCK' }
 */
export function getBulkItemOf(item: Readonly<Item>, blockConversions: Readonly<BlockConversions>): BulkItem | undefined {
    const sold = getSoldStack(item, blockConversions);
    if (!sold) { return undefined; }
    if (sold.stack !== undefined) { return { name: sold.name, type: normalizeType(item.type), stack: sold.stack }; }
    const [only] = isFilledShulker(item) ? parseShulkerContents(item.lore ?? []).items : [];
    const type = only ? normalizeType(only.key.replaceAll(' ', '_')) : normalizeType(item.type);
    const name = getValuationName({ type, name: '', amount: 1 });
    return name === undefined ? undefined : { name, type };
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

/** A unit the amount can be given in */
export interface AmountUnitOption {
    readonly unit: AmountUnit;
    readonly label: string;
    /** Items in one of it */
    readonly items: number;
}

/**
 * The units that make sense for an item: stacks only for an item that
 * stacks, so a shulker box of an unstackable item (an Elytra) holds 27
 * @param type - Item type, for the stack size (`getMaxStackSize`)
 * @returns Items, stacks when it stacks, and shulker boxes
 *
 * @example
 * getAmountUnits('ELYTRA'); // [{ unit: 'items', … }, { unit: 'shulkers', label: 'Shulkers', items: 27 }]
 */
export function getAmountUnits(type: string): readonly AmountUnitOption[] {
    const stack = getMaxStackSize(type);
    const items: AmountUnitOption = { unit: 'items', label: 'Items', items: 1 };
    const shulkers: AmountUnitOption = { unit: 'shulkers', label: 'Shulkers', items: stack * SHULKER_BOX_SLOTS };
    return stack > 1 ? [items, { unit: 'stacks', label: 'Stacks', items: stack }, shulkers] : [items, shulkers];
}

/**
 * The amount typed in the dialog's field
 * @param text - What was typed
 * @returns A whole amount up to {@link MAX_BULK_AMOUNT}; 0 for anything else
 *
 * @example
 * parseBulkAmount('12');    // 12
 * parseBulkAmount('99999'); // 9999
 * parseBulkAmount('1.5');   // 0
 */
export function parseBulkAmount(text: string): number {
    const trimmed = text.trim();
    if (!/^\d+$/.test(trimmed)) { return 0; }
    return Math.min(Number(trimmed), MAX_BULK_AMOUNT);
}

/**
 * The amount after a step of the dialog's − or + button, within 1 and {@link MAX_BULK_AMOUNT}
 * @param text - What the field holds
 * @param step - −1 or +1
 * @returns The new amount; an empty or invalid field steps from 0
 */
export function stepBulkAmount(text: string, step: number): number {
    return Math.min(MAX_BULK_AMOUNT, Math.max(1, parseBulkAmount(text) + step));
}
