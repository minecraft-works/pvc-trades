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

import type { ItemValues, PairPrices } from '../types.js';
import { buildCurrencyGraph, type CurrencyGraph, findCurrencies } from './currency-graph.js';
import { toBaseUnit } from './item-identity.js';
import { getTrustedItemValue } from './statistics.js';

/** Everything derived from one set of trades */
export interface Valuation {
    /** In-stock per-unit prices per (result, cost) pair, in base units */
    readonly pairPrices: PairPrices;
    /** Exchange rates between currencies */
    readonly currencies: CurrencyGraph;
    /** Emerald values derived from trades (anchored to the currency graph) */
    readonly itemValues: ItemValues;
    /**
     * Emerald value of one unit of an item
     * @param name - Valuation name
     * @returns Value in emeralds, or undefined without trusted data
     */
    readonly getValue: (name: string) => number | undefined;
}

/**
 * The data part of a {@link Valuation}: plain maps that can be posted between
 * threads (the shop data worker builds them, ADR-032)
 */
export type PriceTables = Pick<Valuation, 'pairPrices' | 'itemValues'>;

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
 * @returns Currency graph and the currencies' emerald values
 */
export function buildRates(pairPrices: PairPrices): Rates {
    const currencies = buildCurrencyGraph(pairPrices, findCurrencies(pairPrices));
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
 * @returns Valuation
 */
export function assembleValuation(tables: PriceTables, rates: Rates): Valuation {
    const { pairPrices, itemValues } = tables;
    const { currencies, anchors } = rates;
    return {
        pairPrices,
        currencies,
        itemValues,
        getValue(name: string): number | undefined {
            const base = toBaseUnit(name, 1);
            const anchor = anchors.get(base.name.toLowerCase());
            return anchor === undefined ? getTrustedItemValue(name, itemValues) : anchor * base.amount;
        },
    };
}

/**
 * Rebuild a valuation from the tables of `buildValuation()` (e.g. posted by
 * a worker): only the currency graph is derived again, which is cheap
 *
 * @param tables - Pair prices and item values of a valuation
 * @returns The same valuation as the one the tables came from
 *
 * @example
 * const { pairPrices, itemValues } = buildValuation(trades);
 * restoreValuation({ pairPrices, itemValues }).getValue('Sand'); // 0.03
 */
export function restoreValuation(tables: PriceTables): Valuation {
    return assembleValuation(tables, buildRates(tables.pairPrices));
}
