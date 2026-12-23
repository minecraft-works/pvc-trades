/**
 * Shop deals for the game mod (ADR-046): every shop's tradable offers with
 * their Deal %, as the app shows them, in one compact JSON document. Written
 * hourly by the snapshot job and served as is by the history Worker's
 * `GET /shop-deals`; the mod (minecraft-works/pvc-trades-mod) shows them next
 * to the shops. docs/shop-deals.md describes the format; its schema is
 * src/contracts/shop-deals.ts (ADR-051).
 * @module scripts/history/shop-deals
 */

import { SHOP_DEALS_VERSION, type ShopDeals } from '../../src/contracts/shop-deals.js';
import { getResultTitle } from '../../src/formatting.js';
import { isTradable } from '../../src/library.js';
import { getWorldId } from '../../src/map/worlds.js';
import type { DeviationResult } from '../../src/search/deviation.js';
import { getRealStock } from '../../src/search/shop-filter.js';
import { getCostParts } from '../../src/trade-cost.js';
import type { Trade } from '../../src/types.js';
import type { D1Client } from './d1-client.js';

/** Table of the one row with the latest document, created by workers/history/migrations/0005 */
export const SHOP_DEALS_TABLE = 'shop_deals';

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
 * ADR-038) grouped by shop, in the order of the trades, and the places of the
 * shops with none
 * @param trades - Processed trades (the app's pipeline)
 * @param deviations - Each trade's deviation, in the same order
 * @param at - Snapshot time (unix seconds)
 * @returns The document
 */
export function buildShopDeals(trades: readonly Trade[], deviations: readonly (DeviationResult | undefined)[], at: number): ShopDeals {
    const shops = new Map<string, ShopDeals['shops'][number] & { offers: Offer[] }>();
    const others = new Map<string, NonNullable<ShopDeals['closed']>[number]>();
    for (const [index, trade] of trades.entries()) {
        const world = getWorldId(trade.world);
        const place = `${String(trade.x)},${String(trade.y)},${String(trade.z)},${world}`;
        if (!isTradable(trade)) {
            others.set(place, { x: trade.x, y: trade.y, z: trade.z, world });
            continue;
        }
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
    const closedPlaces = [...others].filter(([place]) => !shops.has(place)).map(([, place]) => place);
    return { at, v: SHOP_DEALS_VERSION, shops: [...shops.values()], closed: closedPlaces };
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
