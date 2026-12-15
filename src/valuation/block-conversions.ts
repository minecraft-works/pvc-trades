/**
 * Block conversions (public/block_conversions.json): blocks and the base item
 * they are made of, so "1 Diamond block" and "9 Diamond" compare (ADR-019).
 * Part of the valuation settings (valuation-settings.ts).
 *
 * @module valuation/block-conversions
 */

import * as g from '../guards.js';

const BlockConversionGuard = g.object({
    base: g.string,
    multiplier: g.positiveNumber,
    /** False when the block cannot be crafted back into its base (quartz); such blocks stay a separate item */
    reversible: g.optional(g.boolean)
});

export const BlockConversionsGuard = g.record(BlockConversionGuard);

export type BlockConversions = g.GuardOutput<typeof BlockConversionsGuard>;
