/**
 * Pure text for sharing trades: coordinates, a sentence to paste in chat, or
 * an advertisement grouped by shop.
 *
 * @module trade-share
 */

import { getResultTitle } from './formatting.js';
import { isNether } from './map/worlds.js';
import type { FilterResult } from './search/trade-filter.js';
import { getCostParts } from './trade-cost.js';
import type { Trade } from './types.js';

/**
 * Coordinates as Minecraft shows them, e.g. for pasting into a chat or a note.
 * @param trade - Trade whose shop location is shared
 * @returns "x y z"
 */
export function formatCoordinates(trade: Readonly<Pick<Trade, 'x' | 'y' | 'z'>>): string {
    return `${trade.x} ${trade.y} ${trade.z}`;
}

/** A trade as shown in the results, as far as sharing needs it */
export type SharedTrade = Readonly<Pick<FilterResult, 'displayName' | 'displayAmount'>> & { readonly trade: Trade };

/**
 * Coordinates of every shop among the trades, one shop per line.
 * @param trades - Trades whose shop locations are shared
 * @returns "x y z" lines, in the order the shops first appear, without repeats
 */
export function formatCoordinatesList(trades: readonly Readonly<Pick<Trade, 'x' | 'y' | 'z'>>[]): string {
    return [...new Set(Array.from(trades, formatCoordinates))].join('\n');
}

/**
 * Where a shop is, with the dimension named when it is not the overworld.
 * @param trade - Trade whose shop location is described
 * @returns e.g. "120, 64, -300" or "12, 64, 5 in the Nether"
 */
export function describeLocation(trade: Readonly<Pick<Trade, 'x' | 'y' | 'z' | 'world'>>): string {
    const coordinates = `${trade.x}, ${trade.y}, ${trade.z}`;
    if (isNether(trade.world)) { return `${coordinates} in the Nether`; }
    if (trade.world.toLowerCase().includes('end')) { return `${coordinates} in the End`; }
    return coordinates;
}

/**
 * A sentence offering the trade, ready to paste in chat.
 * @param result - Search result for the trade (shulker contents counted in the item and amount)
 * @returns e.g. "ValeriaShares sells 1 Diamond for 1 Emerald at 120, 64, -300"
 */
export function formatChatMessage(result: SharedTrade): string {
    const { trade, displayAmount } = result;
    const displayName = getResultTitle(trade, result.displayName);
    const cost = getCostParts(trade).map(part => `${part.amount} ${part.name}`).join(' + ');
    const seller = trade.shopOwner ? `${trade.shopOwner} sells` : 'Selling';
    return `${seller} ${displayAmount} ${displayName} for ${cost} at ${describeLocation(trade)}`;
}

/**
 * Chat messages for several trades.
 * @param results - Search results to offer
 * @returns One {@link formatChatMessage} line per trade
 */
export function formatChatMessages(results: readonly SharedTrade[]): string {
    return Array.from(results, formatChatMessage).join('\n');
}

/**
 * How an advertisement names a shop.
 * @param trade - Any trade of the shop
 * @returns e.g. "Diamond Palace by Valeria", "Shop of Valeria" or "Shop"
 */
function describeShop(trade: Readonly<Pick<Trade, 'shopName' | 'shopOwner'>>): string {
    const { shopName, shopOwner } = trade;
    if (shopName && shopOwner) { return `${shopName} by ${shopOwner}`; }
    return shopName ?? (shopOwner ? `Shop of ${shopOwner}` : 'Shop');
}

/**
 * Aligned "amount item -> amount cost" lines for one shop's trades, the way
 * players list a shop by hand.
 * @param results - Trades of one shop
 * @returns One line per trade
 */
function formatOfferLines(results: readonly SharedTrade[]): readonly string[] {
    const rows = results.map(({ trade, displayName, displayAmount }) => {
        const [first, ...rest] = getCostParts(trade);
        const extra = rest.map(part => ` + ${part.amount} ${part.name}`).join('');
        return {
            amount: String(displayAmount),
            item: getResultTitle(trade, displayName),
            costAmount: String(first?.amount ?? ''),
            cost: `${first?.name ?? ''}${extra}`,
        };
    });
    const amountWidth = Math.max(...rows.map(row => row.amount.length));
    const itemWidth = Math.max(...rows.map(row => row.item.length));
    const costWidth = Math.max(...rows.map(row => row.costAmount.length));
    return rows.map(row => `${row.amount.padStart(amountWidth)} ${row.item.padEnd(itemWidth)} -> ${row.costAmount.padStart(costWidth)} ${row.cost}`);
}

/**
 * A post advertising the trades, to paste in Discord: per shop its name and
 * location, then what it sells in a code block. Trades of the same shop
 * (same owner and location) are grouped; shops keep the order in which they
 * first appear.
 * @param results - Search results to advertise
 * @returns The advertisement, shops separated by a blank line
 *
 * @example
 * formatAdvertisement([diamondForEmerald])
 * // Diamond Palace by Valeria. Location 120, 64, -300
 * // **Selling:**
 * // ```
 * // 1 Diamond -> 1 Emerald
 * // ```
 */
export function formatAdvertisement(results: readonly SharedTrade[]): string {
    const shopKey = ({ trade }: SharedTrade): string =>
        [trade.shopOwner ?? '', trade.shopName ?? '', trade.world, trade.x, trade.y, trade.z].join('|');
    return [...new Set(Array.from(results, shopKey))].map(key => {
        const group = results.filter(result => shopKey(result) === key);
        const first = group[0];
        if (!first) { return ''; }
        return [
            `${describeShop(first.trade)}. Location ${describeLocation(first.trade)}`,
            '**Selling:**',
            '```',
            ...formatOfferLines(group),
            '```',
        ].join('\n');
    }).join('\n\n');
}
