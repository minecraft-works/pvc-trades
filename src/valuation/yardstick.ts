/**
 * Yardstick of the Deal % across currencies (ADR-037): for each item, its
 * cheapest market in a currency whose exchange rate is tight enough to compare
 * prices in cash. An offer in another currency is judged against it only when
 * that market is clearly cheaper (`PRICE_GRAPH.MIN_SWITCH_GAP`), so items sold
 * in one currency, or in currencies about as dear, keep their same-currency
 * judgement.
 *
 * @module valuation/yardstick
 */

import { PRICE_GRAPH } from '../constants/thresholds.js';
import type { CurrencyGraph } from './currency-graph.js';
import type { MarketReferences } from './price-graph.js';
import { getRequiredShops } from './statistics.js';
import type { ValuationSettings } from './valuation-settings.js';

/** The item's cheapest market across tight currencies */
export interface Yardstick {
    /** Lowercase valuation name of the currency */
    readonly currency: string;
    /** What one unit usually costs there, in emeralds at the exchange rate */
    readonly value: number;
    /** The market has enough independent shops to count as a market price */
    readonly trusted: boolean;
}

/** Yardstick per item (lowercase valuation name) */
export type Yardsticks = ReadonlyMap<string, Yardstick>;

/** Emerald value (mid rate) of each currency with a tight rate, lowercase */
export type TightRates = ReadonlyMap<string, number>;

/**
 * The currencies whose emerald rate is reliable enough to compare prices
 * across currencies: both a buy and a sell rate, at most
 * `PRICE_GRAPH.MAX_RATE_SPREAD` apart. Emerald itself always counts.
 *
 * @param currencies - The currency graph (ADR-019)
 * @returns Mid emerald rate per tight currency
 *
 * @example
 * getTightRates(valuation.currencies) // Map { 'emerald' => 1, 'diamond' => 157, 'bb coin [loyalty 10]' => 19.6 }
 */
export function getTightRates(currencies: CurrencyGraph): TightRates {
    const rates = new Map<string, number>();
    for (const currency of currencies.currencies) {
        const quote = currencies.quote(currency, 'Emerald');
        if (quote?.buy !== undefined && quote.sell !== undefined && quote.buy <= quote.sell * PRICE_GRAPH.MAX_RATE_SPREAD) {
            rates.set(currency.toLowerCase(), quote.mid);
        }
    }
    return rates;
}

/**
 * The cheapest market of every good in a tight currency. Markets the graph
 * knows nothing more about than their own few shops are left out, and so
 * are currencies (their exchange markets are judged in their own currency).
 *
 * @param references - Reference price per market (price-graph.ts)
 * @param rates - Tight currencies and their emerald rates
 * @param currencies - All currency names of the graph, which are not goods
 * @param settings - Valuation settings: the shops a trusted market needs
 * @returns Yardstick per item
 *
 * @example
 * buildYardsticks(references, rates, graph.currencies, settings).get('golden carrot') // { currency: 'emerald', value: 0.49, trusted: true }
 */
export function buildYardsticks(references: MarketReferences, rates: TightRates, currencies: readonly string[], settings: ValuationSettings): Yardsticks {
    const isCurrency = new Set(currencies.map(name => name.toLowerCase()));
    const yardsticks = new Map<string, Yardstick>();
    for (const [key, reference] of references) {
        const separator = key.indexOf('|');
        const item = key.slice(0, separator);
        const currency = key.slice(separator + 1);
        const rate = rates.get(currency);
        const trusted = reference.shops >= getRequiredShops(item, settings);
        if (rate === undefined || isCurrency.has(item) || !(trusted || reference.informed)) { continue; }
        const value = reference.price * rate;
        const current = yardsticks.get(item);
        if (!current || value < current.value) { yardsticks.set(item, { currency, value, trusted }); }
    }
    return yardsticks;
}
