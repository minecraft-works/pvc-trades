/**
 * Valuation
 *
 * Single entry point that turns trades into prices (ADR-019): in-stock trades
 * in base units feed one market (pair prices), the currency graph derives
 * exchange rates from it, and item values in emeralds are anchored to those
 * rates. Deal %, the Rates tab and flips all read from the result.
 *
 * @module valuation/valuation
 */

import type { Trade, TradeInput } from '../types.js';
import { toValuationInput } from './item-identity.js';
import { calculateItemValues, calculatePairPrices } from './item-values.js';
import { assembleValuation, BASE_CURRENCY, buildRates, type Valuation } from './valuation-model.js';

/**
 * Build all prices from the current trades. Only in-stock trades count:
 * sold-out offers cannot be used and the feed has no timestamps to age them.
 *
 * @param trades - All processed trades
 * @returns Pair prices, currency graph and item values
 *
 * @example
 * const valuation = buildValuation(trades);
 * valuation.currencies.quote('Netherite ingot', 'Diamond block'); // { buy: 16, sell: 8, ... }
 * valuation.getValue('Sand'); // 0.03
 */
export function buildValuation(trades: readonly Trade[]): Valuation {
    const inputs: TradeInput[] = [];
    for (const trade of trades) {
        if (trade.stock <= 0) { continue; }
        const input = toValuationInput(trade);
        if (input) { inputs.push(input); }
    }

    const pairPrices = calculatePairPrices(inputs);
    const rates = buildRates(pairPrices);
    const itemValues = calculateItemValues(inputs, BASE_CURRENCY, rates.anchors);
    return assembleValuation({ pairPrices, itemValues }, rates);
}
