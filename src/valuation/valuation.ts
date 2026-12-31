/**
 * Valuation
 *
 * Single entry point that turns trades into prices (ADR-019): in-stock trades
 * in base units feed one market (pair prices), the currency graph derives
 * exchange rates from it, and item values in emeralds are anchored to those
 * rates. The price graph gives every market a reference price and every good
 * a yardstick across currencies (ADR-037). Deal %, the exchange rates and flips
 * all read from the result.
 *
 * @module valuation/valuation
 */

import { isTradable } from '../library.js';
import type { Trade } from '../types.js';
import { calculateItemValues, calculatePairPrices } from './item-values.js';
import type { MarketPriceMap } from './market-price.js';
import { buildMarketReferences } from './price-graph.js';
import { toValuationInput, type TradeInput } from './trade-input.js';
import { assembleValuation, BASE_CURRENCY, buildRates, type Valuation } from './valuation-model.js';
import type { ValuationSettings } from './valuation-settings.js';
import { buildYardsticks, getTightRates } from './yardstick.js';

/**
 * Build all prices from the current trades. Only trades that can be made
 * count: sold-out offers and shops with a full chest (ADR-038) cannot be
 * used, and the feed has no timestamps to age them.
 * Fits the price graph too (ADR-037), so this runs in the shop data worker.
 *
 * @param trades - All processed trades
 * @param settings - Valuation settings: thresholds, core currencies, block conversions
 * @param historyPrices - Optional 30-day smoothed historical prices keyed by `result|cost`
 * @returns Pair prices, currency graph, item values, market references and yardsticks
 *
 * @example
 * const valuation = buildValuation(trades, settings);
 * valuation.currencies.quote('Netherite ingot', 'Diamond block'); // { buy: 16, sell: 8, ... }
 * valuation.getValue('Sand'); // 0.03
 */
export function buildValuation(trades: readonly Trade[], settings: ValuationSettings, historyPrices?: MarketPriceMap): Valuation {
    const inputs: TradeInput[] = [];
    for (const trade of trades) {
        if (!isTradable(trade)) { continue; }
        const input = toValuationInput(trade, settings.blockConversions);
        if (input) { inputs.push(input); }
    }

    const pairPrices = calculatePairPrices(inputs);
    const rates = buildRates(pairPrices, settings, historyPrices);
    const itemValues = calculateItemValues(inputs, BASE_CURRENCY, settings, rates.anchors);
    const marketReferences = buildMarketReferences(pairPrices, { settings, historyPrices, anchor: BASE_CURRENCY.toLowerCase() });
    const tightRates = getTightRates(rates.currencies);
    const yardsticks = buildYardsticks(marketReferences, tightRates, rates.currencies.currencies, settings);
    return assembleValuation({ pairPrices, itemValues, marketReferences, tightRates, yardsticks, historyPrices }, rates, settings);
}
