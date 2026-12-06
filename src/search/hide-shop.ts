/**
 * Pure helpers for hiding a shop or owner (ADR-041): what hiding a trade's
 * shop or owner records, and the names the menu and the toasts use. Only the
 * row menu and the Buying menu's lazy rows need them.
 *
 * @module search/hide-shop
 */

import type { Trade } from '../types.js';
import { type HiddenShop, type Place, placeOf } from './hidden-shops.js';
import { ADMIN_SHOPS_LABEL, isAdminShop } from './shop-filter.js';

/**
 * What hiding a trade's shop records
 * @param trade - Trade in the shop
 * @returns The shop, by its place
 */
export function shopToHide(trade: Readonly<Place & Pick<Trade, 'shopName' | 'shopOwner'>>): HiddenShop {
    const name = trade.shopName ?? `Shop at ${trade.x}, ${trade.y}, ${trade.z}`;
    return { kind: 'shop', owner: trade.shopOwner ?? '', place: placeOf(trade), name };
}

/**
 * What hiding a trade's owner records
 * @param trade - Trade of the owner
 * @returns The owner, or undefined when the trade has none
 */
export function ownerToHide(trade: Readonly<Pick<Trade, 'shopOwner'>>): HiddenShop | undefined {
    return trade.shopOwner ? { kind: 'owner', owner: trade.shopOwner } : undefined;
}

/**
 * Name of a hidden entry, for the menu and the toast
 * @param entry - Hidden owner or shop
 * @returns e.g. "all shops of Ann", "Admin shops" or "End Item Vendor by .player1"
 */
export function describeHiddenShop(entry: HiddenShop): string {
    if (entry.kind === 'owner') {
        return isAdminShop({ shopOwner: entry.owner }) ? ADMIN_SHOPS_LABEL : `all shops of ${entry.owner}`;
    }
    return entry.owner ? `${entry.name} by ${entry.owner}` : entry.name;
}
