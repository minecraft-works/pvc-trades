/**
 * Item Names
 *
 * What an item stack is called, as the table shows it and the search finds
 * it: a renamed item is its type with the seller's name ("Dirt “Diamond”",
 * ADR-018), a filled shulker box shows as its contents, a named bundle as a
 * bundle with its name. What an item is priced under is item-identity.ts.
 * Pure.
 *
 * @module valuation/item-names
 */

import { formatName } from '../formatting.js';
import { findNamedItemLens, normalizeItemId } from '../named-items.js';
import type { Item, ShulkerItem } from '../types.js';

export interface ShulkerParseResult {
    items: ShulkerItem[];
    defaultName: string;
    defaultTotal: number;
}

function normalizeType(type: string): string {
    return type.replace('minecraft:', '').toUpperCase();
}

/**
 * Whether an item is a shulker box with listed contents
 * @param item - Item stack
 * @returns True for a filled shulker box
 */
export function isFilledShulker(item: Readonly<Item>): boolean {
    return normalizeType(item.type).includes('SHULKER_BOX') && (item.lore?.length ?? 0) > 0;
}

/**
 * Whether an item is a bundle (any colour). The shop data never lists what
 * is inside a bundle, unlike shulker boxes.
 * @param item - Item stack
 * @returns True for a bundle
 */
export function isBundle(item: Readonly<Item>): boolean {
    return /(?:^|_)BUNDLE$/.test(normalizeType(item.type));
}

/**
 * A bundle the seller named: its contents decide its worth, and they are
 * unknown. On this server they are almost always map art (a multi-map set).
 * @param item - Item stack
 * @returns True for a bundle with a seller-given name
 */
export function isNamedBundle(item: Readonly<Item>): boolean {
    return getItemLabel(item) !== undefined && isBundle(item);
}

/** A lore line of a filled shulker box naming one stack in it, e.g. "- 64x DIAMOND" */
const SHULKER_CONTENT_LINE: Readonly<RegExp> = /-\s*(?<quantity>\d+)x\s+(?<item>.+)/i;

/**
 * Whether a lore line of a filled shulker box names a stack in it; those lines
 * are what {@link parseShulkerContents} reads
 * @param line - Lore line
 * @returns True for a contents line
 */
export function isShulkerContentLine(line: string): boolean {
    return SHULKER_CONTENT_LINE.test(line);
}

/**
 * Parse shulker box lore to extract contained items and quantities.
 *
 * @param lore - Array of lore lines from shulker box item
 * @returns Parsed result with items array and default display values
 *
 * @example
 * parseShulkerContents(['- 64x DIAMOND', '- 32x GOLD_INGOT'])
 * // { items: [{key: 'diamond', name: 'Diamond', total: 64}, ...], defaultName: 'Diamond', defaultTotal: 64 }
 */
export function parseShulkerContents(lore: readonly string[]): Readonly<ShulkerParseResult> {
    const counts: Record<string, number> = {};
    for (const line of lore) {
        const match = SHULKER_CONTENT_LINE.exec(line);
        if (match?.groups?.['quantity'] && match.groups['item']) {
            const amt = Number.parseInt(match.groups['quantity'], 10);
            const item = match.groups['item'].trim();
            counts[item] = (counts[item] ?? 0) + amt;
        }
    }

    const items: ShulkerItem[] = Object.entries(counts).map(([key, total]) => {
        const formatted = key.replaceAll('_', ' ').toLowerCase();
        return {
            key: key.toLowerCase(),
            name: formatted.charAt(0).toUpperCase() + formatted.slice(1),
            total
        };
    });

    items.sort((a, b) => b.total - a.total);

    const firstItem = items[0];
    if (!firstItem) { return { items: [], defaultName: 'Shulker box', defaultTotal: 1 }; }
    return { items, defaultName: firstItem.name, defaultTotal: firstItem.total };
}

/**
 * Describe an item stack for display: a filled shulker box with one kind of
 * content shows as that content ("1728 Cobblestone"); a mixed shulker lists
 * its contents; a named bundle shows as a bundle with its name; anything else
 * uses the item's own name ({@link getItemName}) and amount.
 *
 * @param item - Item stack
 * @returns Display amount and name
 *
 * @example
 * describeItemStack({ type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x SAND'] }) // { amount: 64, name: 'Sand' }
 * describeItemStack({ type: 'BLUE_BUNDLE', name: 'Coca-Cola', amount: 1 })             // { amount: 1, name: 'Blue bundle “Coca-Cola”' }
 * describeItemStack({ type: 'DIRT', name: 'Diamond', amount: 3 })                      // { amount: 3, name: 'Dirt “Diamond”' }
 */
export function describeItemStack(item: Readonly<Item>): { readonly amount: number; readonly name: string } {
    const label = getItemLabel(item);
    const labelSuffix = label ? ` “${label}”` : '';
    if (!isFilledShulker(item)) {
        return { amount: item.amount, name: isBundle(item) ? `${getTypeName(item)}${labelSuffix}` : getItemName(item) };
    }
    const contents = parseShulkerContents(item.lore ?? []).items;
    const [only] = contents;
    if (contents.length === 1 && only) { return { amount: only.total * item.amount, name: `${only.name}${labelSuffix}` }; }
    return { amount: item.amount, name: `${getTypeName(item)}${labelSuffix} (${contents.map(content => content.name).join(', ')})` };
}

/**
 * The item's type name, ignoring any name the seller gave it
 * @param item - Item stack
 * @returns e.g. "Blue bundle", "Shulker box"
 */
export function getTypeName(item: Readonly<Item>): string {
    return formatName({ ...item, name: '' });
}

/**
 * The name a seller gave an item that makes it something else than it is,
 * e.g. "Diamond" on a dirt: shown in quotes after its type. A name that only
 * repeats the type, the named items whose name is what they are (currencies
 * and claim blocks, named-items.ts, which also check the type) and the name
 * of a filled shulker box ({@link getItemLabel}) don't count.
 *
 * @param item - Item stack
 * @returns The seller's name, or undefined
 *
 * @example
 * getRenamedLabel({ type: 'DIRT', name: 'Diamond', amount: 1 })        // 'Diamond'
 * getRenamedLabel({ type: 'END_CRYSTAL', name: 'BB Coin', amount: 1 }) // undefined
 */
export function getRenamedLabel(item: Readonly<Item>): string | undefined {
    const name = item.name.trim();
    return !name || isFilledShulker(item) || name.toLowerCase() === getTypeName(item).toLowerCase()
        || findNamedItemLens(name, normalizeItemId(item.type)) ? undefined : name;
}

/**
 * The name of an item stack as it is traded. A renamed item is its type with
 * the seller's name ({@link getRenamedLabel}, "Dirt “Diamond”"): a shop takes
 * only that exact stack, so it is neither shown nor priced as the item it is
 * named after (ADR-018). A name that only repeats the type is the type;
 * currencies, claim blocks and filled shulker boxes keep their name.
 *
 * @param item - Item stack
 * @returns Display name
 *
 * @example
 * getItemName({ type: 'DIRT', name: 'Diamond', amount: 1 })             // 'Dirt “Diamond”'
 * getItemName({ type: 'DIAMOND', name: 'diamond', amount: 1 })          // 'Diamond'
 * getItemName({ type: 'END_CRYSTAL', name: 'BB Coin', amount: 1 })      // 'Bb coin'
 */
export function getItemName(item: Readonly<Item>): string {
    const label = getRenamedLabel(item);
    return label === undefined ? formatName({ ...item, name: item.name.trim() }) : `${getTypeName(item)} “${label}”`;
}

/**
 * The name a seller gave a filled shulker box or a bundle, e.g. "mending" on
 * a box of enchanted books or "Coca-Cola" on a bundle of map art. Names that
 * only repeat the item type or the box contents are skipped.
 *
 * @param item - Item stack
 * @returns The seller's name, or undefined (also for other items)
 *
 * @example
 * getItemLabel({ type: 'SHULKER_BOX', name: 'mending', amount: 1, lore: ['- 1x ENCHANTED_BOOK'] }) // 'mending'
 * getItemLabel({ type: 'SHULKER_BOX', name: 'Sand', amount: 1, lore: ['- 64x SAND'] })             // undefined
 * getItemLabel({ type: 'BUNDLE', name: 'Coca-Cola', amount: 1 })                                   // 'Coca-Cola'
 */
export function getItemLabel(item: Readonly<Item>): string | undefined {
    const label = item.name.trim();
    if (!label || !(isFilledShulker(item) || isBundle(item))) { return undefined; }
    const lower = label.toLowerCase();
    const contents = isFilledShulker(item) ? parseShulkerContents(item.lore ?? []).items : [];
    const isRedundant = lower === getTypeName(item).toLowerCase()
        || contents.some(content => content.name.toLowerCase() === lower);
    return isRedundant ? undefined : label;
}

/**
 * Names an item stack can be found by: its own name (a renamed item's with
 * its type, {@link getItemName}), plus shulker contents or the type of a
 * named bundle.
 *
 * @param item - Item stack
 * @returns Display names (any case)
 */
export function getItemStackNames(item: Readonly<Item>): readonly string[] {
    if (isNamedBundle(item)) { return [getTypeName(item), formatName(item)]; }
    const contents = isFilledShulker(item) ? parseShulkerContents(item.lore ?? []).items.map(content => content.name) : [];
    return [getItemName(item), ...contents];
}
