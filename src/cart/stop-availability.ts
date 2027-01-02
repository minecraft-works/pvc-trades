/**
 * Whether a route stop is sold out: its shop no longer has the item for sale
 * in the current shop data. The cart keeps a line's trade as it was added
 * (ADR-041), so a stop outlives its trade: the shop stopped selling it, its
 * stock ran out, or its chest is full (ADR-038, `isTradable()`). The route
 * marks such a stop "Sold out" and keeps it. A new price is no reason: the
 * shop's place and the item are what count, not the trade's key.
 *
 * @module cart/stop-availability
 */

import { isTradable } from '../library.js';
import type { Trade } from '../types.js';

/** What a shop offers, whatever it asks for it */
type Offer = Pick<Trade, 'x' | 'y' | 'z' | 'world' | 'resultName'>;

/**
 * An offer's place and item, as one text
 * @param trade - The trade
 * @returns Its key, e.g. "100,64,200,overworld|Emerald"
 */
function offerKey(trade: Offer): string {
    return `${String(trade.x)},${String(trade.y)},${String(trade.z)},${trade.world}|${trade.resultName}`;
}

/**
 * Create the check of whether a cart trade's stop is sold out; the offers it
 * looks in are read once per shop data (by the trades' identity)
 * @param getTrades - The current shop data's trades
 * @returns True for a trade whose shop has none of its item to sell now;
 *   false while no shop data is in (nothing can be told yet)
 * @example
 * const isSoldOut = createSoldOutCheck(() => dataLoader.getAllTrades());
 * isSoldOut(cartItem.trade); // true once the shop's stock of it is 0
 */
export function createSoldOutCheck(getTrades: () => readonly Trade[]): (trade: Offer) => boolean {
    let seen: readonly Trade[] | undefined;
    let offers: ReadonlySet<string> = new Set();
    return (trade) => {
        const trades = getTrades();
        if (trades.length === 0) { return false; }
        if (trades !== seen) {
            seen = trades;
            offers = new Set(trades.filter(offer => isTradable(offer)).map(offer => offerKey(offer)));
        }
        return !offers.has(offerKey(trade));
    };
}
