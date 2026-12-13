/**
 * Rate Presentation
 *
 * Amounts of a currency in the unit people think in (ADR-019): large
 * amounts and whole numbers of blocks are shown in blocks ("16 Diamond
 * block" rather than "144 Diamond"), and the block of a currency.
 *
 * @module valuation/rate-presentation
 */

import { formatAmount, SNAP_TOLERANCE } from '../formatting.js';
import { getBlockConversionTable } from './block-conversion-table.js';
import type { BlockConversions } from './block-conversions.js';

/** From this many base units, a price reads better in blocks */
const BLOCK_DISPLAY_THRESHOLD = 64;

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

/**
 * The block that crafts back into a base item, if any
 * @param base - Base item name
 * @param conversions - Block conversions; the thread's table (block-conversion-table.ts) when not given
 * @returns Block name and its size in base units
 *
 * @example
 * getBlockOf('Diamond') // { name: 'Diamond block', multiplier: 9 }
 */
export function getBlockOf(
    base: string,
    conversions: BlockConversions = getBlockConversionTable()
): { readonly name: string; readonly multiplier: number } | undefined {
    const baseKey = base.toLowerCase();
    for (const [block, conversion] of Object.entries(conversions)) {
        if (conversion.reversible !== false && conversion.base.toLowerCase() === baseKey) {
            return { name: capitalize(block), multiplier: conversion.multiplier };
        }
    }
    return undefined;
}

function isWholeMultiple(value: number, multiplier: number): boolean {
    const blocks = value / multiplier;
    return blocks >= 1 && Math.abs(blocks - Math.round(blocks)) <= SNAP_TOLERANCE * blocks;
}

/**
 * Whether an amount of a currency reads better in its block
 * @param amount - Amount in base units
 * @param multiplier - Block size in base units
 * @returns True to show blocks
 */
function prefersBlock(amount: number, multiplier: number): boolean {
    return amount >= BLOCK_DISPLAY_THRESHOLD || isWholeMultiple(amount, multiplier);
}

/**
 * Express an amount of a currency in the unit people think in: blocks for
 * large amounts or whole numbers of blocks, otherwise the base item.
 *
 * @param amount - Amount in base units
 * @param currency - Currency name (base unit)
 * @param conversions - Block conversions; the thread's table (block-conversion-table.ts) when not given
 * @returns Amount and unit to show
 *
 * @example
 * presentAmount(144, 'Emerald') // { amount: 16, unit: 'Emerald block' }
 * presentAmount(13, 'Emerald')  // { amount: 13, unit: 'Emerald' }
 */
export function presentAmount(
    amount: number,
    currency: string,
    conversions: BlockConversions = getBlockConversionTable()
): { readonly amount: number; readonly unit: string } {
    const block = getBlockOf(currency, conversions);
    if (!block || !prefersBlock(amount, block.multiplier)) { return { amount, unit: currency }; }
    return { amount: amount / block.multiplier, unit: block.name };
}

/**
 * An emerald value in diamonds, what players count in; in emeralds when
 * diamonds have no value (trade chains, ADR-047)
 * @param emeralds - Value in emeralds
 * @param diamondValue - Emerald value of one diamond
 * @returns e.g. '≈ 38 Diamond', '≈ 0.36 Diamond' or '6,885 Emerald'
 */
export function formatInDiamonds(emeralds: number, diamondValue: number | undefined): string {
    if (diamondValue === undefined || diamondValue <= 0) { return `${formatAmount(emeralds)} Emerald`; }
    return `≈ ${formatAmount(emeralds / diamondValue)} Diamond`;
}

/**
 * How many times its start something is worth
 * @param value - What it is worth now
 * @param startValue - What it was worth at the start (same unit)
 * @returns e.g. '×1.2', '×4.8' or '×109'
 */
export function formatMultiplier(value: number, startValue: number): string {
    return `×${formatAmount(value / startValue)}`;
}