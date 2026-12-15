/**
 * Trade mapping rules (public/trade_conversions.json): custom items a shop
 * sells under a plain item type, given their own name (library.ts
 * `applyMapping()`). The page loads them with its shop data; the scripts read
 * the file.
 *
 * @module data-loader/mapping-rules
 */

import * as g from '../guards.js';

export const MappingRuleGuard = g.object({
    item: g.string,
    originalName: g.optional(g.string),
    enchant: g.optional(g.record(g.number)),
    customName: g.string,
    lore: g.optional(g.string)
});

export type MappingRule = g.GuardOutput<typeof MappingRuleGuard>;
