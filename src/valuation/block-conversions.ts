/**
 * Block conversions (public/block_conversions.json): blocks and the base item
 * they are made of, so "1 Diamond block" and "9 Diamond" compare (ADR-019).
 * Part of the valuation settings (valuation-settings.ts).
 *
 * @module valuation/block-conversions
 */

import * as v from 'valibot';

const BlockConversionSchema = v.object({
    base: v.string(),
    multiplier: v.pipe(v.number(), v.gtValue(0)),
    /** False when the block cannot be crafted back into its base (quartz); such blocks stay a separate item */
    reversible: v.optional(v.boolean())
});

export const BlockConversionsSchema = v.record(v.string(), BlockConversionSchema);

export type BlockConversions = v.InferOutput<typeof BlockConversionsSchema>;
