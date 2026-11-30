/**
 * Pure description of what a trade costs: the amount and name of each cost
 * item, as shown in the table, cart, flips and shared adverts.
 *
 * @module trade-cost
 */

import { formatQuantity } from './formatting.js';
import { formatUnitPrice } from './search/query.js';
import type { Trade } from './types.js';
import { describeItemStack } from './valuation/item-identity.js';

/**
 * Display amount and name of each cost item; a filled shulker box shows its
 * contents ("1728× Cobblestone") rather than "1× Shulker box".
 *
 * @param trade - Trade whose cost should be described
 * @returns One entry per cost item
 */
export function getCostParts(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>): readonly { readonly amount: number; readonly name: string }[] {
    return trade.item2 ? [describeItemStack(trade.item1), describeItemStack(trade.item2)] : [describeItemStack(trade.item1)];
}

/**
 * Format a trade's cost with per-item amounts (handles two-item costs).
 *
 * @param trade - Trade whose cost should be formatted
 * @returns Human-readable cost, e.g. "5× Diamond block + 5× Emerald block"
 *
 * @example
 * formatTradeCost(trade) // '64× Emerald'
 */
export function formatTradeCost(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>): string {
    return getCostParts(trade).map(part => formatQuantity(part.amount, part.name)).join(' + ');
}

/**
 * Format a trade's cost item names without amounts (handles two-item costs).
 *
 * @param trade - Trade whose cost names should be formatted
 * @returns Cost names joined with " + ", e.g. "Diamond block + Emerald block"
 */
export function formatTradeCostNames(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>): string {
    return getCostParts(trade).map(part => part.name).join(' + ');
}

/**
 * Total displayed cost amount (shulker contents counted), for sorting.
 *
 * @param trade - Trade
 * @returns Sum of displayed cost amounts
 */
export function getTotalCostAmount(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>): number {
    return getCostParts(trade).reduce((sum, part) => sum + part.amount, 0);
}

/**
 * Get cost display info for a trade (handles multi-item costs).
 * The first amount fills the amount column; later amounts stay next to their
 * own item name, so "2 Gold ingot + 6 Iron ingot" reads as one cost.
 * @param trade - Trade to extract cost info from
 * @returns Formatted cost amount, name and tooltip strings for display
 */
export function getCostDisplayInfo(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>): Readonly<{ costAmt: string; costName: string; costTitle: string }> {
    const parts = getCostParts(trade);
    const first = parts[0];
    if (!first) { throw new Error('Trade cost is missing'); }
    const remainingNames = parts.slice(1).map(part => `${part.amount} ${part.name}`);
    return {
        costAmt: String(first.amount),
        costName: [first.name, ...remainingNames].join(' + '),
        costTitle: formatTradeCost(trade),
    };
}

/**
 * Per-item price for the cost cell's badge. Only given for single-item costs
 * (a shulker of one kind counts as its contents) when more than one item is
 * received; otherwise the cost column already is the per-item price.
 * @param trade - Trade
 * @param displayAmount - Number of items received (shulker contents counted)
 * @returns The price text, e.g. "2 each", or an empty string for no badge
 */
export function getUnitPriceText(trade: Readonly<Pick<Trade, 'item1' | 'item2'>>, displayAmount: number): string {
    const [cost, ...rest] = getCostParts(trade);
    // Mixed shulkers keep their own name, so the badge would be meaningless
    if (!cost || rest.length > 0 || displayAmount <= 1 || cost.name.includes('(')) { return ''; }
    return formatUnitPrice(cost.amount, displayAmount);
}
