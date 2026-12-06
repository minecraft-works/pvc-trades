/**
 * Shop piles for the bulk planners (ADR-041): trades of one shop that hand
 * out the same stack (`getStackKey`, chest-space.ts) draw on one pile, so a
 * shop with "1 Diamond" at stock 640 and "64 Diamond" at stock 10 holds 640
 * diamonds, not 1280. The pile holds the largest stock × amount among those
 * trades, as `getMinimumSlots` counts it (ADR-038); admin shops have no
 * limit (ADR-024). Buying draws on the shop's pile of what it sells, selling
 * on its pile of what it pays with. Pure.
 *
 * @module bulk/bulk-piles
 */

import { getStackKey } from '../chest-space.js';
import { isAdminShop } from '../search/shop-filter.js';
import type { Trade } from '../types.js';

/** Items left in each pile, by pile key; a pile not in it is still full */
export type Piles = ReadonlyMap<string, number>;

/** What a planned trade takes from its pile */
export interface PileDraw {
    /** The shop's pile of the stack the trade hands out ({@link getPileKey}) */
    readonly pile: string;
    /** Items (`resultItem.amount`) one trade takes from the pile */
    readonly draw: number;
    /** Trades it allows on its own: its stock, unlimited at admin shops */
    readonly limit: number;
    /** Items in the pile before any trade: unlimited at admin shops */
    readonly pileSize: number;
}

/**
 * The pile a trade draws on: the stack it hands out, in its shop
 * @param trade - Trade
 * @returns Pile key: shop location and stack identity (`getStackKey`)
 */
function getPileKey(trade: Readonly<Trade>): string {
    return `${trade.x},${trade.y},${trade.z},${trade.world}|${getStackKey(trade.resultItem)}`;
}

/**
 * How much each shop holds of each stack it hands out: the largest stock ×
 * amount among the trades drawing on it
 * @param trades - Trades
 * @returns Items per pile key
 */
export function getPileSizes(trades: readonly Trade[]): ReadonlyMap<string, number> {
    const sizes = new Map<string, number>();
    for (const trade of trades) {
        const key = getPileKey(trade);
        sizes.set(key, Math.max(sizes.get(key) ?? 0, trade.stock * trade.resultItem.amount));
    }
    return sizes;
}

/**
 * What a trade takes from its pile
 * @param trade - Trade
 * @param pileSizes - Items each shop holds per stack ({@link getPileSizes})
 * @returns Its pile, draw and limits; unlimited at admin shops (ADR-024)
 */
export function toPileDraw(trade: Readonly<Trade>, pileSizes: ReadonlyMap<string, number>): PileDraw {
    const admin = isAdminShop(trade);
    const pile = getPileKey(trade);
    return {
        pile,
        draw: Math.max(1, trade.resultItem.amount),
        limit: admin ? Number.POSITIVE_INFINITY : trade.stock,
        pileSize: admin ? Number.POSITIVE_INFINITY : pileSizes.get(pile) ?? 0,
    };
}

/**
 * Trades a planned trade still allows: its own stock, and what is left in its pile
 * @param offer - What the trade takes from its pile
 * @param piles - Items left per pile
 * @returns Trades
 */
export function getAvailable(offer: PileDraw, piles: Piles): number {
    const left = piles.get(offer.pile) ?? offer.pileSize;
    return Math.min(offer.limit, Math.floor(left / offer.draw));
}

/**
 * Take trades from a pile
 * @param piles - Items left per pile
 * @param offer - What the trade takes from its pile
 * @param purchases - Trades made
 * @returns The piles after them
 */
export function drawFrom(piles: Piles, offer: PileDraw, purchases: number): Piles {
    if (purchases <= 0) { return piles; }
    const left = (piles.get(offer.pile) ?? offer.pileSize) - purchases * offer.draw;
    return new Map([...piles, [offer.pile, left]]);
}
