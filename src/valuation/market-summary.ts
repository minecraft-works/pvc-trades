/**
 * Market Summary
 *
 * The stock-weighted competitive unit price of every item per currency, as the
 * price history records it (ADR-029, ADR-069). Built from the same in-stock
 * pair prices, `reasonablePrice()`, and independent-shop counts as the
 * valuation model (ADR-018, ADR-019, ADR-069), so a recorded price matches
 * what Exchange Rates and Deal % use.
 *
 * @module valuation/market-summary
 */

import { isTradable } from '../library.js';
import type { Trade } from '../types.js';
import { getPairKey } from './item-identity.js';
import { calculatePairPrices } from './item-values.js';
import { reasonablePrice } from './market-price.js';
import { countIndependentShops } from './statistics.js';
import { toValuationInput, type TradeInput } from './trade-input.js';
import type { ValuationSettings } from './valuation-settings.js';

/** One (item, currency) pair at one moment */
export interface MarketRow {
    /** Lowercase valuation name of the item bought, in base units (e.g. `diamond`, not `diamond block`) */
    readonly item: string;
    /** Lowercase valuation name of the item paid, in base units */
    readonly currency: string;
    /** Stock-weighted competitive price (ADR-069) in currency units per item unit; undefined once vanished */
    readonly median: number | undefined;
    /** Lowest price per item unit; undefined once the pair has vanished */
    readonly min: number | undefined;
    /** In-stock offers */
    readonly offers: number;
    /** Independent shops among the offers (ADR-001) */
    readonly shops: number;
}

/** Options for {@link summarizeMarket} */
export interface MarketSummaryOptions {
    /** Pairs with fewer independent shops have no trusted median and are left out */
    readonly minShops: number;
    /** Pairs with a longer item or currency name are left out */
    readonly maxNameLength: number;
}

/**
 * Summarise the market: one row per (item, currency) pair of tradable
 * (in stock, chest not full), single-cost trades with enough independent shops. Trades with a second
 * cost item, mixed shulker boxes and unidentifiable items are left out, as
 * in the deviation model.
 *
 * @param trades - All processed trades
 * @param settings - Valuation settings: the independent-shop count
 * @param options - Evidence threshold and name limit
 * @returns Rows sorted by item, then currency
 *
 * @example
 * summarizeMarket(trades, settings, { minShops: 2, maxNameLength: 128 });
 * // [{ item: 'elytra', currency: 'diamond', median: 14.5, min: 12, offers: 6, shops: 4 }, ...]
 */
export function summarizeMarket(trades: readonly Trade[], settings: ValuationSettings, options: MarketSummaryOptions): readonly MarketRow[] {
    const inputs = trades.flatMap(trade => (isTradable(trade) ? [toValuationInput(trade, settings.blockConversions)] : []))
        .filter((input): input is TradeInput => input !== undefined);
    const names = new Map<string, { readonly item: string; readonly currency: string }>();
    for (const input of inputs) {
        if (input.item2) { continue; }
        const item = input.resultName.toLowerCase();
        const currency = input.item1Name.toLowerCase();
        names.set(getPairKey(item, currency), { item, currency });
    }

    const rows: MarketRow[] = [];
    for (const [key, prices] of calculatePairPrices(inputs)) {
        const pair = names.get(key);
        const shops = countIndependentShops(prices, settings);
        const fits = pair !== undefined && pair.item.length <= options.maxNameLength && pair.currency.length <= options.maxNameLength;
        if (fits && shops >= options.minShops) {
            rows.push({
                ...pair,
                shops,
                median: reasonablePrice(prices),
                min: Math.min(...prices.map(entry => entry.price)),
                offers: prices.length,
            });
        }
    }
    return rows.toSorted((a, b) => a.item.localeCompare(b.item) || a.currency.localeCompare(b.currency));
}
