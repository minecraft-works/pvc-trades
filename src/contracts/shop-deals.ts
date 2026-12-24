/**
 * Shop deals for the game mod (ADR-046, docs/shop-deals.md): every shop's
 * tradable offers with their Deal %, the document the snapshot job writes
 * (scripts/history/shop-deals.ts) and the history Worker's `GET /shop-deals`
 * serves as is. A contract (ADR-051): the mod reads it.
 *
 * @module contracts/shop-deals
 */

import * as v from 'valibot';

import { WORLD_IDS } from './primitives.js';

/** Version of the document's shape; a change a version 1 reader can't ignore gets a new one */
export const SHOP_DEALS_VERSION = 1;

const Count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const Coordinate = v.pipe(v.number(), v.safeInteger());
const Name = v.pipe(v.string(), v.minLength(1));

const ShopDealsOfferSchema = v.object({
    item: Name,
    /** The feed's own item type and custom name, for the game mod to compare with items in the game (ADR-049) */
    type: Name,
    /** Missing: the item has no custom name */
    name: v.optional(Name),
    amount: Count,
    costs: v.pipe(v.array(v.object({ name: Name, amount: Count })), v.minLength(1), v.maxLength(2)),
    /** Missing: unlimited (admin shops, ADR-024) */
    stock: v.optional(Count),
    /** Deal % (negative: cheaper than usual); missing when the app shows none */
    deal: v.optional(v.number()),
    /** True: a good deal, false: a bad one; missing: neutral or no Deal % */
    good: v.optional(v.boolean()),
    /** A thin market: shown as "≈", never a deal */
    estimate: v.optional(v.literal(true)),
});

/** A shop's place, whole blocks */
const ShopDealsPlaceSchema = v.object({
    x: Coordinate,
    y: Coordinate,
    z: Coordinate,
    world: v.picklist(WORLD_IDS),
});

const ShopDealsShopSchema = v.object({
    ...ShopDealsPlaceSchema.entries,
    shop: v.optional(Name),
    owner: v.optional(Name),
    offers: v.pipe(v.array(ShopDealsOfferSchema), v.minLength(1)),
});

/** The document served by `GET /shop-deals` */
export const ShopDealsSchema = v.object({
    v: v.literal(SHOP_DEALS_VERSION),
    /** Snapshot it belongs to (hour-aligned unix seconds) */
    at: Count,
    shops: v.array(ShopDealsShopSchema),
    /**
     * The places of the other shops: nothing tradable (no stock, every chest
     * full, or no trades at all), so the mod knows every shopkeeper. Missing in
     * documents from before
     */
    closed: v.optional(v.array(ShopDealsPlaceSchema)),
});

export type ShopDeals = v.InferOutput<typeof ShopDealsSchema>;
