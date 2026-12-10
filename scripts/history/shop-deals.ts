/**
 * Shop deals for the game mod (ADR-046): every shop's tradable offers with
 * their Deal %, as the app shows them, in one compact JSON document. Written
 * hourly by the snapshot job and served as is by the history Worker's
 * `GET /shop-deals`; the mod (minecraft-works/pvc-trades-mod) shows them next
 * to the shops. docs/shop-deals.md describes the format, with an example the
 * tests validate.
 * @module scripts/history/shop-deals
 */

import * as v from 'valibot';

import { getResultTitle } from '../../src/formatting.js';
import { isTradable } from '../../src/library.js';
import { getWorldId } from '../../src/map/worlds.js';
import { getRealStock } from '../../src/search/shop-filter.js';
import { getCostParts } from '../../src/trade-cost.js';
import type { DeviationResult, Trade } from '../../src/types.js';
import type { D1Client } from './d1-client.js';

/** Version of the document's shape; a change a version 1 reader can't ignore gets a new one */
const SHOP_DEALS_VERSION = 1;

/** Table of the one row with the latest document, created by workers/history/migrations/0005 */
export const SHOP_DEALS_TABLE = 'shop_deals';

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

const ShopDealsShopSchema = v.object({
    x: Coordinate,
    y: Coordinate,
    z: Coordinate,
    world: v.picklist(['overworld', 'the_nether', 'the_end']),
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
});

export type ShopDeals = v.InferOutput<typeof ShopDealsSchema>;
type Offer = ShopDeals['shops'][number]['offers'][number];

/**
 * An offer of the document, its Deal % in whole percents as the app shows them
 * @param trade - The trade
 * @param deviation - Its deviation, if the app shows one
 * @returns The offer
 */
function toOffer(trade: Readonly<Trade>, deviation: Readonly<DeviationResult> | undefined): Offer {
    const stock = getRealStock(trade);
    return {
        item: getResultTitle(trade),
        type: trade.resultItem.type,
        ...(trade.resultItem.name && { name: trade.resultItem.name }),
        amount: trade.resultAmount,
        costs: getCostParts(trade).map(part => ({ name: part.name, amount: part.amount })),
        ...(stock !== undefined && { stock }),
        ...(deviation !== undefined && { deal: Math.round(deviation.percent) }),
        ...(deviation?.isGood !== undefined && { good: deviation.isGood }),
        ...((deviation?.basis === 'estimate') && { estimate: true as const }),
    };
}

/**
 * The shop deals document: the tradable offers (in stock, chest not full,
 * ADR-038) grouped by shop, in the order of the trades
 * @param trades - Processed trades (the app's pipeline)
 * @param deviations - Each trade's deviation, in the same order
 * @param at - Snapshot time (unix seconds)
 * @returns The document
 */
export function buildShopDeals(trades: readonly Trade[], deviations: readonly (DeviationResult | undefined)[], at: number): ShopDeals {
    const shops = new Map<string, ShopDeals['shops'][number] & { offers: Offer[] }>();
    for (const [index, trade] of trades.entries()) {
        if (!isTradable(trade)) { continue; }
        const world = getWorldId(trade.world);
        const place = `${String(trade.x)},${String(trade.y)},${String(trade.z)},${world}`;
        let shop = shops.get(place);
        if (!shop) {
            shop = {
                world, x: trade.x, y: trade.y, z: trade.z,
                ...(trade.shopName && { shop: trade.shopName }),
                ...(trade.shopOwner && { owner: trade.shopOwner }),
                offers: [],
            };
            shops.set(place, shop);
        }
        shop.offers.push(toOffer(trade, deviations[index]));
    }
    return { at, v: SHOP_DEALS_VERSION, shops: [...shops.values()] };
}

/**
 * Store the document as the latest, in the one row of {@link SHOP_DEALS_TABLE}
 * @param client - D1 client
 * @param deals - The document
 */
export async function recordShopDeals(client: D1Client, deals: ShopDeals): Promise<void> {
    await client.query(`INSERT INTO ${SHOP_DEALS_TABLE}(id, ts, body) VALUES (1, ?1, ?2)
        ON CONFLICT(id) DO UPDATE SET ts = excluded.ts, body = excluded.body`, [deals.at, JSON.stringify(deals)]);
}
