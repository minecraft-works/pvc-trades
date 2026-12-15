/**
 * The cart's shopping list: what its trades cost and give in total. Pure.
 *
 * @module cart/shopping-list
 */

import { getResultTitle } from '../formatting.js';
import type { Trade } from '../types.js';
import { describeItemStack } from '../valuation/item-names.js';

export interface ShoppingList {
    costs: Map<string, number>;   // itemName -> totalAmount
    gains: Map<string, number>;   // itemName -> totalAmount
}

/**
 * Aggregate shopping list costs and gains from cart items.
 * Pure function - takes cart items, returns aggregated totals.
 *
 * @param cartItems - Array of cart items with trade and quantity
 * @returns ShoppingList with costs and gains maps
 *
 * @example
 * const list = aggregateShoppingList(cart);
 * console.log(list.costs.get('Diamond')); // Total diamonds needed
 */
export function aggregateShoppingList(cartItems: readonly { readonly trade: Readonly<Trade>; readonly quantity: number }[]): Readonly<ShoppingList> {
    const costs = new Map<string, number>();
    const gains = new Map<string, number>();

    for (const cartItem of cartItems) {
        const { trade, quantity } = cartItem;
        // Aggregate costs (a filled shulker counts as its contents)
        for (const item of trade.item2 ? [trade.item1, trade.item2] : [trade.item1]) {
            const { amount, name } = describeItemStack(item);
            costs.set(name, (costs.get(name) ?? 0) + amount * quantity);
        }

        // Aggregate gains
        const gainAmount = trade.resultAmount * quantity;
        const gain = getResultTitle(trade);
        gains.set(gain, (gains.get(gain) ?? 0) + gainAmount);
    }

    return { costs, gains };
}
