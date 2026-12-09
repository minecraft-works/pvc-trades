/**
 * A trade as one line, in the order it happens: what you give, an arrow,
 * what you get ("8× Diamond block → 1728× Emerald block"). Trade lines
 * outside the trade table read this way (route, copied route, navigation,
 * map, Flips); the get side is the one to make stronger. The cart's
 * shopping lines use both sides apart: the get side as the product, the
 * give side as its price. Pure.
 *
 * @module trade-line
 */

import { formatQuantity, getResultTitle } from './formatting.js';
import { getCostParts } from './trade-cost.js';
import type { Trade } from './types.js';

/** Between what a trade takes and what it gives; Minecraft's chat shows it too */
export const TRADE_ARROW = '→';

/** The two sides of a trade line, as text */
export interface TradeLine {
    /** What you hand over, e.g. "12× Diamond + 1× Book" */
    readonly give: string;
    /** What you get, e.g. "1× Enchanted book" */
    readonly get: string;
}

/** What a trade line needs of a trade */
export type TradeLineTrade = Readonly<Pick<Trade, 'item1' | 'item2' | 'resultAmount' | 'resultName' | 'resultTypeName' | 'resultLabel'>>;

/** How to tell a trade */
export interface TradeLineOptions {
    /** How many times the trade is made: every amount is multiplied (a route stop's totals). 1 by default */
    readonly times?: number;
    /** What the get side shows instead of the trade's own result (a search result's shulker contents) */
    readonly get?: { readonly amount: number; readonly name: string };
}

/**
 * The give and get sides of a trade: the cost items joined with "+", the
 * sold item under the name the app shows it by (a renamed item as its type
 * with the seller's name, a filled shulker box as its contents)
 * @param trade - Trade
 * @param options - How many times, and what to show as the result
 * @returns Both sides
 *
 * @example
 * describeTradeLine(oresTrade);                // { give: '8× Diamond block', get: '1728× Emerald block' }
 * describeTradeLine(bankTrade, { times: 3 }); // { give: '48× Emerald block', get: '3× Diamond' }
 */
export function describeTradeLine(trade: TradeLineTrade, options: TradeLineOptions = {}): TradeLine {
    const times = options.times ?? 1;
    const give = getCostParts(trade).map(part => formatQuantity(part.amount * times, part.name)).join(' + ');
    const amount = options.get?.amount ?? trade.resultAmount;
    return { give, get: formatQuantity(amount * times, getResultTitle(trade, options.get?.name)) };
}

/**
 * Two sides as one line
 * @param give - What you hand over
 * @param get - What you get
 * @returns e.g. "8 Diamond block → 1,728 Emerald block"
 */
export function joinTradeLine(give: string, get: string): string {
    return `${give} ${TRADE_ARROW} ${get}`;
}

/**
 * A trade as one line of text, give → get
 * @param trade - Trade
 * @param options - How many times, and what to show as the result
 * @returns e.g. "12× Diamond + 1× Book → 1× Enchanted book"
 */
export function formatTradeLine(trade: TradeLineTrade, options: TradeLineOptions = {}): string {
    const { give, get } = describeTradeLine(trade, options);
    return joinTradeLine(give, get);
}
