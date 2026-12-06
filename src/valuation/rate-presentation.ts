/**
 * Rate Presentation
 *
 * Amounts of a currency in the unit people think in (ADR-019): large
 * amounts and whole numbers of blocks are shown in blocks ("16 Diamond
 * block" rather than "144 Diamond"), and the block of a currency.
 *
 * @module valuation/rate-presentation
 */

import { currencyDisplayName, formatAmount, SNAP_TOLERANCE } from '../formatting.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { Flip } from './flips.js';

/** From this many base units, a price reads better in blocks */
const BLOCK_DISPLAY_THRESHOLD = 64;

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

/**
 * The block that crafts back into a base item, if any
 * @param base - Base item name
 * @returns Block name and its size in base units
 *
 * @example
 * getBlockOf('Diamond') // { name: 'Diamond block', multiplier: 9 }
 */
export function getBlockOf(base: string): { readonly name: string; readonly multiplier: number } | undefined {
    const baseKey = base.toLowerCase();
    for (const [block, conversion] of Object.entries(blockConversionsStore.get())) {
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
 * @returns Amount and unit to show
 *
 * @example
 * presentAmount(144, 'Emerald') // { amount: 16, unit: 'Emerald block' }
 * presentAmount(13, 'Emerald')  // { amount: 13, unit: 'Emerald' }
 */
export function presentAmount(amount: number, currency: string): { readonly amount: number; readonly unit: string } {
    const block = getBlockOf(currency);
    if (!block || !prefersBlock(amount, block.multiplier)) { return { amount, unit: currency }; }
    return { amount: amount / block.multiplier, unit: block.name };
}

/**
 * A flip's profit per trip as the flips list shows it: in blocks when that reads better.
 * @param flip - Flip
 * @returns e.g. '+10 Emerald' or '+16 Diamond block'
 */
export function formatFlipProfit(flip: Pick<Flip, 'currency' | 'profit'>): string {
    const shown = presentAmount(flip.profit, flip.currency);
    return `+${formatAmount(shown.amount)} ${currencyDisplayName(shown.unit)}`;
}
