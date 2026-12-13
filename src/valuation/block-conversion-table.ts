/**
 * Block conversion table
 *
 * The block conversions (block_conversions.json) that the item identity
 * helpers (item-identity.ts: `toBaseUnit()` and what builds on it) and the
 * rate presentation use when they are not given any. Each thread sets it
 * once with what it loaded: the page through the block conversions store,
 * the shop data and chain scan workers from their settings message, the Node
 * scripts from the file. The valuation pipeline itself is given its
 * conversions in its settings (valuation-settings.ts).
 *
 * @module valuation/block-conversion-table
 */

import type { BlockConversions } from './block-conversions.js';

let table: Readonly<BlockConversions> = {};

/**
 * The block conversions of this thread
 * @returns The conversions last set, none before that
 */
export function getBlockConversionTable(): Readonly<BlockConversions> {
    return table;
}

/**
 * Set the block conversions of this thread
 * @param conversions - Conversions validated with `BlockConversionsSchema`
 *
 * @example
 * setBlockConversionTable({ 'diamond block': { base: 'diamond', multiplier: 9 } });
 * toBaseUnit('Diamond block', 2); // { name: 'Diamond', amount: 18 }
 */
export function setBlockConversionTable(conversions: Readonly<BlockConversions>): void {
    table = conversions;
}
