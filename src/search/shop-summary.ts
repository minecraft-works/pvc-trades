/**
 * Pure: the shop at a map location, or a player's shops, and how many trades
 * their filter would show, for the shop map's info panel. Only the map (the
 * maps-lazy chunk) uses it, so it stays out of the initial chunk (ADR-021).
 *
 * @module search/shop-summary
 */

import type { Trade } from '../types.js';
import { matchesShopFilter, type ShopFilter } from './shop-filter.js';

/** The shop at one location, for the map dialog */
export interface ShopSummary {
    readonly shopName: string | undefined;
    readonly shopOwner: string | undefined;
    /** Filter showing this shop's trades, when the owner is known */
    readonly filter: ShopFilter | undefined;
    /** In-stock trades that filter shows */
    readonly tradeCount: number;
}

/**
 * Describe the shop at a location and how many trades its filter would show.
 *
 * @param trades - All trades
 * @param location - Shop location
 * @param location.x - X coordinate
 * @param location.y - Y coordinate
 * @param location.z - Z coordinate
 * @param location.world - World name
 * @returns Shop name, owner, filter and trade count, or undefined if no trade is there
 */
export function summarizeShopAt(
    trades: readonly Trade[],
    location: Readonly<{ x: number; y: number; z: number; world: string }>
): ShopSummary | undefined {
    const isHere = (trade: Readonly<Trade>): boolean =>
        Math.trunc(trade.x) === Math.trunc(location.x)
        && Math.trunc(trade.y) === Math.trunc(location.y)
        && Math.trunc(trade.z) === Math.trunc(location.z)
        && trade.world === location.world;
    const here = trades.find(trade => isHere(trade));
    if (!here) { return undefined; }

    const filter: ShopFilter | undefined = here.shopOwner ? { owner: here.shopOwner, shop: here.shopName } : undefined;
    const tradeCount = filter ? trades.filter(trade => trade.stock > 0 && matchesShopFilter(trade, filter)).length : 0;
    return { shopName: here.shopName, shopOwner: here.shopOwner, filter, tradeCount };
}

/**
 * Describe the shops of an owner (e.g. a player clicked on the map) and how
 * many trades their filter would show.
 *
 * @param trades - All trades
 * @param owner - Player name (case-insensitive)
 * @returns Owner filter and in-stock trade count, or undefined if the player has no shops
 */
export function summarizeOwner(trades: readonly Trade[], owner: string): ShopSummary | undefined {
    const filter: ShopFilter = { owner };
    const owned = trades.filter(trade => matchesShopFilter(trade, filter));
    if (owned.length === 0) { return undefined; }
    return {
        filter,
        shopName: undefined,
        shopOwner: owned[0]?.shopOwner ?? owner,
        tradeCount: owned.filter(trade => trade.stock > 0).length,
    };
}
