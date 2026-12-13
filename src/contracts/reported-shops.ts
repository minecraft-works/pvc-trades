/**
 * Shops the game mod reports (`POST /shops` of the sync Worker, ADR-048,
 * docs/sync-protocol.md "What the mod does"). A contract (ADR-051), shared by
 * the sync Worker, which checks the reports, and the shops Worker, which
 * merges them into the admin shops.
 *
 * @module contracts/reported-shops
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from './limits.js';
import { BlockXZ, BlockY, Integer, Name128, WORLD_IDS } from './primitives.js';

/** Most enchantments on one item of a reported trade */
const MAX_ITEM_ENCHANTMENTS = 16;

/** An item of a reported trade, written as the shop feed writes items */
const ShopItemSchema = v.object({
    /** Item id in capitals without namespace: `PAPER`, `DIAMOND_BLOCK` */
    type: v.pipe(v.string(), v.regex(/^[A-Z0-9_]{1,64}$/u)),
    /** Custom name as plain text; empty for none */
    name: v.optional(Name128, ''),
    lore: v.optional(v.pipe(v.array(v.pipe(v.string(), v.maxLength(256))), v.maxLength(16))),
    /** Enchantment id to level: `{ "minecraft:efficiency": 1 }` */
    enchant: v.optional(v.pipe(
        v.record(v.pipe(v.string(), v.maxLength(64), v.regex(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/u)), v.pipe(Integer, v.minValue(1), v.maxValue(255))),
        v.check(enchant => Object.keys(enchant).length <= MAX_ITEM_ENCHANTMENTS),
    )),
    amount: v.pipe(Integer, v.minValue(1), v.maxValue(999)),
});

/** One trade of a reported shop: what you hand over (1–2 items) and what you get */
const ShopTradeSchema = v.object({
    costs: v.pipe(v.array(ShopItemSchema), v.minLength(1), v.maxLength(2)),
    result: ShopItemSchema,
});

/** Body of `POST /shops`: a server shop the game mod saw, with every trade its window offered */
export const ReportedShopSchema = v.object({
    /** The shopkeeper's name tag */
    name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(64)),
    x: BlockXZ,
    y: BlockY,
    z: BlockXZ,
    world: v.picklist(WORLD_IDS),
    trades: v.pipe(v.array(ShopTradeSchema), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_SHOP_TRADES)),
});

export type ReportedShop = v.InferOutput<typeof ReportedShopSchema>;
export type ReportedShopItem = v.InferOutput<typeof ShopItemSchema>;
