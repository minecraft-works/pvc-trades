/**
 * A trade as input of the valuation (item values, Deal %, market summary):
 * its items as priced components (item-identity.ts). Only the shop data
 * pipeline uses it (in its worker, or shop-pipeline on the main thread), so
 * it stays out of the page's initial chunk (ADR-021).
 *
 * @module valuation/trade-input
 */

import type { Item, Trade } from '../types.js';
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
}

/**
 * Value an item stack in emeralds by summing the value of its components.
 *
 * @param item - Item stack to value
 * @param getValue - Looks up the per-unit value of a valuation name
 * @returns Total value, or undefined if any component has no trusted value
 */
export function valueItemStack(
    item: Readonly<Item>,
    getValue: (name: string) => number | undefined
): number | undefined {
    const components = getItemComponents(item);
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
 * @returns Valuation input, or undefined if the trade cannot be used for pricing
 */
export function toValuationInput(trade: Readonly<Trade>): TradeInput | undefined {
    const result = getSingleComponent(trade.resultItem);
    const cost = getSingleComponent(trade.item1);
    if (!result || !cost) { return undefined; }

    let item2: Item | undefined;
    if (trade.item2) {
        const second = getSingleComponent(trade.item2);
        if (!second) { return undefined; }
        item2 = { type: second.name, name: second.name, amount: second.amount };
    }

    return {
        item2,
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
