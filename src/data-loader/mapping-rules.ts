/**
 * Trade mapping rules (public/trade_conversions.json): custom items a shop
 * sells under a plain item type, given their own name (library.ts
 * `applyMapping()`). The page loads them with its shop data; the scripts read
 * the file.
 *
 * @module data-loader/mapping-rules
 */

import * as v from 'valibot';

export const MappingRuleSchema = v.object({
    item: v.string(),
    originalName: v.optional(v.string()),
    enchant: v.optional(v.record(v.string(), v.number())),
    customName: v.string(),
    lore: v.optional(v.string())
});

export type MappingRule = v.InferOutput<typeof MappingRuleSchema>;
