/**
 * Valuation model
 *
 * The {@link Valuation} type, and how one is put together from its price
 * tables and the exchange rates derived from them. `buildValuation()`
 * (valuation.ts) calculates the tables from trades; the page restores a
 * valuation from the tables the shop data worker posts (ADR-032), without
 * loading the code that calculates them.
 *
 * @module valuation/valuation-model
 */

import { buildCurrencyGraph, type CurrencyGraph, findCurrencies } from './currency-graph.js';
import { toBaseUnit } from './item-identity.js';
import type { PairPrices } from './item-values.js';
import type { MarketPriceMap } from './market-price.js';
import type { MarketReferences } from './price-graph.js';
import { getTrustedItemValue, type ItemValues } from './statistics.js';
import type { ValuationSettings } from './valuation-settings.js';
import type { TightRates, Yardsticks } from './yardstick.js';

/** Everything derived from one set of trades */
export interface Valuation {
    /** In-stock per-unit prices per (result, cost) pair, in base units */
    readonly pairPrices: PairPrices;
    /** Exchange rates between currencies */
    readonly currencies: CurrencyGraph;
    /** Emerald values derived from trades (anchored to the currency graph) */
    readonly itemValues: ItemValues;
    /** Reference price per market from the price graph (ADR-037) */
    readonly marketReferences: MarketReferences;
    /** Emerald rate of the currencies that can be compared across (ADR-037) */
    readonly tightRates: TightRates;
    /** Each good's cheapest market in a tight currency (ADR-037) */
    readonly yardsticks: Yardsticks;
    /** Optional 30-day smoothed historical prices used to build this valuation */
    readonly historyPrices?: MarketPriceMap | undefined;
    /**
     * Emerald value of one unit of an item
     * @param name - Valuation name
     * @returns Value in emeralds, or undefined without trusted data
     */
    readonly getValue: (name: string) => number | undefined;
}

/**
 * The data part of a {@link Valuation}: plain maps that can be posted between
 * threads (the shop data worker builds them, ADR-032). The price graph and the
 * yardsticks are only calculated there, so the page never loads that code.
 */
export type PriceTables = Readonly<Pick<Valuation, 'pairPrices' | 'itemValues' | 'marketReferences' | 'tightRates' | 'yardsticks' | 'historyPrices'>>;

/** Currency that item values are expressed in */
export const BASE_CURRENCY = 'Emerald';

/** Exchange rates between the currencies, and the emerald value of each currency (lowercase) */
export interface Rates {
    readonly currencies: CurrencyGraph;
    readonly anchors: ReadonlyMap<string, number>;
}

/**
 * Exchange rates from pair prices
 * @param pairPrices - In-stock pair prices
 * @param settings - Valuation settings
 * @param historyPrices - Optional 30-day smoothed historical prices keyed by `result|cost`
 * @returns Currency graph and the currencies' emerald values
 */
export function buildRates(pairPrices: PairPrices, settings: ValuationSettings, historyPrices?: MarketPriceMap): Rates {
    const currencies = buildCurrencyGraph(pairPrices, findCurrencies(pairPrices, settings), settings, historyPrices);
    const anchors = new Map<string, number>();
    for (const currency of currencies.currencies) {
        const value = currencies.quote(currency, BASE_CURRENCY)?.mid;
        if (value !== undefined) { anchors.set(currency.toLowerCase(), value); }
    }
    return { currencies, anchors };
}

/**
 * Put a valuation together from its tables and the rates derived from them
 * @param tables - Pair prices and item values
 * @param rates - Rates built from the same pair prices, see {@link buildRates}
 * @param settings - The valuation settings the tables were built with
 * @returns Valuation
 */
export function assembleValuation(tables: PriceTables, rates: Rates, settings: ValuationSettings): Valuation {
    const { itemValues } = tables;
    const { currencies, anchors } = rates;
    return {
        ...tables,
        currencies,
        getValue(name: string): number | undefined {
            const base = toBaseUnit(name, 1, settings.blockConversions);
            const anchor = anchors.get(base.name.toLowerCase());
            return anchor === undefined ? getTrustedItemValue(name, itemValues, settings) : anchor * base.amount;
        },
    };
}

/**
 * Rebuild a valuation from the tables of `buildValuation()` (e.g. posted by
 * a worker): only the currency graph is derived again, which is cheap
 *
 * @param tables - Price tables of a valuation, see {@link toPriceTables}
 * @param settings - The valuation settings the tables were built with
 * @returns The same valuation as the one the tables came from
 *
 * @example
 * restoreValuation(toPriceTables(buildValuation(trades, settings)), settings).getValue('Sand'); // 0.03
 */
export function restoreValuation(tables: PriceTables, settings: ValuationSettings): Valuation {
    return assembleValuation(tables, buildRates(tables.pairPrices, settings, tables.historyPrices), settings);
}

/**
 * The plain tables of a valuation, to post between threads
 * @param valuation - Valuation
 * @returns Its price tables
 */
export function toPriceTables(valuation: Valuation): PriceTables {
    const { pairPrices, itemValues, marketReferences, tightRates, yardsticks, historyPrices } = valuation;
    return { pairPrices, itemValues, marketReferences, tightRates, yardsticks, historyPrices };
}
