/**
 * A trade as input of the valuation (item values, Deal %, market summary):
 * its items as priced components (item-identity.ts). Only the shop data
 * pipeline uses it (in its worker, or shop-pipeline on the main thread), so
 * it stays out of the page's initial chunk (ADR-021).
 *
 * @module valuation/trade-input
 */

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { getItemComponents, getSingleComponent } from './item-identity.js';

export interface TradeInput {
    readonly resultName: string;
    readonly resultAmount: number;
    readonly costName: string;
    readonly costAmount: number;
    readonly item1Name: string;
    readonly item2?: Item | undefined;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Shop owner, if known */
    readonly owner?: string | undefined;
    /** Units of the result item available in stock (Infinity for admin shops) */
    readonly stock?: number | undefined;
}

/**
 * Value an item stack in emeralds by summing the value of its components.
 *
 * @param item - Item stack to value
 * @param getValue - Looks up the per-unit value of a valuation name
 * @param conversions - Block conversions (valuation settings)
 * @returns Total value, or undefined if any component has no trusted value
 */
export function valueItemStack(
    item: Readonly<Item>,
    getValue: (name: string) => number | undefined,
    conversions: Readonly<BlockConversions>
): number | undefined {
    const components = getItemComponents(item, conversions);
    if (!components) { return undefined; }
    let total = 0;
    for (const component of components) {
        const value = getValue(component.name);
        if (value === undefined) { return undefined; }
        total += value * component.amount;
    }
    return total;
}

/**
 * Convert a trade into item-value calculation input. Trades involving
 * unidentifiable items or mixed shulker boxes are skipped (undefined), since
 * they cannot be attributed to a single item price.
 *
 * @param trade - Processed trade
 * @param conversions - Block conversions (valuation settings)
 * @returns Valuation input, or undefined if the trade cannot be used for pricing
 */
export function toValuationInput(trade: Readonly<Trade>, conversions: Readonly<BlockConversions>): TradeInput | undefined {
    const result = getSingleComponent(trade.resultItem, conversions);
    const cost = getSingleComponent(trade.item1, conversions);
    if (!result || !cost) { return undefined; }

    let item2: Item | undefined;
    if (trade.item2) {
        const second = getSingleComponent(trade.item2, conversions);
        if (!second) { return undefined; }
        item2 = { type: second.name, name: second.name, amount: second.amount };
    }

    const isAdmin = trade.shopOwner?.toLowerCase() === ADMIN_SHOP_OWNER.toLowerCase();
    const stock = isAdmin ? Number.POSITIVE_INFINITY : trade.displayStock * result.amount;

    return {
        item2,
        stock,
        resultName: result.name,
        resultAmount: result.amount,
        costName: cost.name,
        costAmount: cost.amount,
        item1Name: cost.name,
        x: trade.x,
        y: trade.y,
        z: trade.z,
        owner: trade.shopOwner,
    };
}
