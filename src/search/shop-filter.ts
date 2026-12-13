/**
 * Pure helpers for limiting results to one shop or one shop owner: matching,
 * and URL state (the Buying menu's suggestions are shop-suggestions.ts, the
 * map's shop summaries shop-summary.ts).
 *
 * @module search/shop-filter
 */

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import type { Trade } from '../types.js';

/** Limits the results to one player's shops, or to one of their shops */
export interface ShopFilter {
    /** Shop owner (case-insensitive) */
    readonly owner: string;
    /** Shop name; all of the owner's shops when absent */
    readonly shop?: string | undefined;
}

/** URL query parameter holding the shop owner filter */
const OWNER_PARAM = 'owner';
/** URL query parameter holding the shop name filter */
const SHOP_PARAM = 'shop';

/** The filter that shows every admin shop (`?owner=Server Admins`) */
export const ADMIN_SHOPS_FILTER: ShopFilter = { owner: ADMIN_SHOP_OWNER };

/** Name of the admin shops as a group, in the menu and on its pill */
export const ADMIN_SHOPS_LABEL = 'Admin shops';

/** A shop location with its name and owner, for markers on the map */
export interface ShopLocation {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly shopName: string | undefined;
    readonly shopOwner: string | undefined;
}

function equalsIgnoreCase(a: string | undefined, b: string | undefined): boolean {
    return a !== undefined && a.toLowerCase() === b?.toLowerCase();
}

/**
 * Whether a trade is in an admin shop: the server's own spawn shops, which
 * sell at fixed prices with unlimited stock.
 *
 * @param trade - Trade to check
 * @returns True for an admin shop
 */
export function isAdminShop(trade: Readonly<Pick<Trade, 'shopOwner'>>): boolean {
    return equalsIgnoreCase(trade.shopOwner, ADMIN_SHOP_OWNER);
}

/**
 * Whether a shop filter shows admin shops: all of them, or one of them.
 *
 * @param filter - Shop filter, if any
 * @returns True if the filter is on the admin owner
 */
export function isAdminFilter(filter: ShopFilter | undefined): boolean {
    return filter !== undefined && equalsIgnoreCase(filter.owner, ADMIN_SHOP_OWNER);
}

/**
 * The stock to rank a trade by. Admin shops report a placeholder (their stock
 * is unlimited), which must not make them look plentiful in a sort or a tie-break.
 *
 * @param trade - Trade
 * @returns Stock shown for the trade, or undefined for an admin shop
 */
export function getRealStock(trade: Readonly<Pick<Trade, 'shopOwner' | 'displayStock'>>): number | undefined {
    return isAdminShop(trade) ? undefined : trade.displayStock;
}

/**
 * Whether a trade belongs to the filtered owner (and shop, if given).
 *
 * @param trade - Trade to check
 * @param filter - Shop filter
 * @returns True if the trade is in the filtered shop(s)
 *
 * @example
 * matchesShopFilter(trade, { owner: '.player1', shop: 'End Item Vendor' })
 */
export function matchesShopFilter(trade: Readonly<Pick<Trade, 'shopName' | 'shopOwner'>>, filter: ShopFilter): boolean {
    if (!equalsIgnoreCase(trade.shopOwner, filter.owner)) { return false; }
    return filter.shop === undefined || equalsIgnoreCase(trade.shopName, filter.shop);
}

/**
 * Short label for a shop filter.
 *
 * @param filter - Shop filter
 * @returns "Shop name · owner", or just the owner
 */
export function formatShopFilter(filter: ShopFilter): string {
    return filter.shop ? `${filter.shop} · ${filter.owner}` : filter.owner;
}

/**
 * Read the shop filter from a URL query string.
 *
 * @param search - `location.search`, e.g. "?owner=.player1&shop=End%20Item%20Vendor"
 * @returns The filter, or undefined without an owner
 */
export function readShopFilter(search: string): ShopFilter | undefined {
    const parameters = new URLSearchParams(search);
    const owner = parameters.get(OWNER_PARAM)?.trim();
    if (!owner) { return undefined; }
    const shop = parameters.get(SHOP_PARAM)?.trim();
    return shop ? { owner, shop } : { owner };
}

/**
 * Build a URL with the shop filter, keeping all other parts.
 *
 * @param href - Current URL
 * @param filter - Shop filter, or undefined to remove it
 * @returns Updated URL string
 */
export function buildShopFilterHref(href: string, filter: ShopFilter | undefined): string {
    const url = new URL(href);
    url.searchParams.delete(OWNER_PARAM);
    url.searchParams.delete(SHOP_PARAM);
    if (filter) {
        url.searchParams.set(OWNER_PARAM, filter.owner);
        if (filter.shop) { url.searchParams.set(SHOP_PARAM, filter.shop); }
    }
    return url.href;
}
