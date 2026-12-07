/**
 * Name Formatting Utilities
 *
 * Extracted as a leaf module to prevent circular dependencies.
 * These functions depend only on `types.ts`.
 *
 * @module formatting
 */

import type { Item, Trade } from './types.js';

/**
 * Format an item's display name from its type or name field.
 * Replaces underscores with spaces and applies title case (first letter
 * uppercase, rest lowercase).
 *
 * @param item - The item to format
 * @returns Formatted display string
 *
 * @example
 * formatName({ type: 'DIAMOND_PICKAXE', name: '', amount: 1 }) // 'Diamond pickaxe'
 * formatName({ type: 'ITEM', name: 'Vote Diamond', amount: 1 }) // 'Vote diamond'
 */
export function formatName(item: Readonly<Item>): string {
    const text = item.name || item.type.replaceAll('_', ' ');
    if (!text) { return ''; }
    const lower = text.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Format an amount of an item, as the cart, route and navigation show it.
 *
 * @param amount - How many
 * @param name - Item name
 * @returns Amount and name, e.g. "64× Emerald"
 */
export function formatQuantity(amount: number, name: string): string {
    return `${amount}× ${name}`;
}

/**
 * The name a trade's sold item is shown under in text (cart, route, copied
 * lines, tooltips): a renamed item as its type with the seller's name,
 * "Dirt “Diamond”", though its `resultName` (which keys the trade) is "Diamond"
 *
 * @param trade - Trade
 * @param shownName - Name otherwise shown, e.g. the shulker content a search found
 * @returns Display name
 */
export function getResultTitle(trade: Readonly<Pick<Trade, 'resultName' | 'resultTypeName' | 'resultLabel'>>, shownName = trade.resultName): string {
    return trade.resultTypeName ? `${trade.resultTypeName} “${trade.resultLabel ?? ''}”` : shownName;
}

/** Relative distance to a whole number that still counts as that whole number */
export const SNAP_TOLERANCE = 0.02;

/**
 * Format an amount for display: whole numbers from 10, two significant
 * digits below, and values within 2% of a whole number shown as that number.
 *
 * @param value - Amount, or undefined when unknown
 * @returns Formatted amount, or a dash
 *
 * @example
 * formatAmount(17.2)   // '17'
 * formatAmount(5.22)   // '5.2'
 * formatAmount(7.95)   // '8'
 * formatAmount(1728)   // '1,728'
 */
export function formatAmount(value: number | undefined): string {
    if (value === undefined || !Number.isFinite(value)) { return '\u2014'; }
    const whole = Math.round(value);
    if (value >= 10 || (whole > 0 && Math.abs(value - whole) <= SNAP_TOLERANCE * value)) {
        return whole.toLocaleString('en-US');
    }
    return value.toLocaleString('en-US', { maximumSignificantDigits: 2 });
}

/**
 * Display name of a currency: first letter capitalised, without the
 * enchantment signature that only serves to tell items apart
 * @param name - Valuation name, e.g. "Bb coin [loyalty 10]"
 * @returns Name as shown, e.g. "Bb coin"
 */
export function currencyDisplayName(name: string): string {
    const signatureStart = name.indexOf(' [');
    const plain = signatureStart === -1 ? name : name.slice(0, signatureStart);
    return plain.charAt(0).toUpperCase() + plain.slice(1).toLowerCase();
}
