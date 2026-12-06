/**
 * Rate Table
 *
 * The exchange rates dialog's table (ADR-019): every currency priced in one unit the
 * user picks, so the rows compare at a glance. A row reads "1 Gold ingot =
 * Buy x / Sell y Diamond": Buy is what shops ask for one (you pay x), Sell
 * what shops pay for one (you get y). The direction is always the same,
 * whichever way the shops list the trade: shops that sell diamonds for Bb
 * coins pay diamonds for Bb coins, so they set the Bb coin's Sell.
 *
 * @module valuation/rate-table
 */

import { currencyDisplayName, SNAP_TOLERANCE } from '../formatting.js';
import type { CurrencyGraph } from './currency-graph.js';

/** Units the table can be shown in, in order of preference; the first one present is the default */
const RATE_UNITS: readonly string[] = ['Diamond', 'Emerald', 'Netherite ingot'];

/** One currency priced in the table's unit */
export interface RateRow {
    /** Currency (valuation name, base unit) */
    readonly currency: string;
    /** What shops ask for one, in the unit */
    readonly buy: number | undefined;
    /** What shops pay for one, in the unit */
    readonly sell: number | undefined;
    /** One number to order by (geometric mean of the sides), undefined without a rate */
    readonly value: number | undefined;
    /** Currencies passed through when no shop trades this currency for the unit directly */
    readonly via: readonly string[];
    /** Buy and sell crossed and both show the mid rate */
    readonly crossed: boolean;
    /** The row of the unit itself (1 = 1) */
    readonly isUnit: boolean;
}

/** All currencies in one unit: the core currencies, then the server's own (coins, certificates) */
export interface RateTable {
    readonly unit: string;
    readonly core: readonly RateRow[];
    readonly other: readonly RateRow[];
}

const lower = (name: string): string => name.toLowerCase();

/**
 * Units the table can be shown in: Diamond, Emerald and Netherite ingot, those that have rates
 * @param currencies - Currencies of the graph
 * @returns Units, the default first; the first currency when none of them trades
 *
 * @example
 * getRateUnits(['Netherite ingot', 'Diamond', 'Emerald']) // ['Diamond', 'Emerald', 'Netherite ingot']
 */
export function getRateUnits(currencies: readonly string[]): readonly string[] {
    const known = new Set(currencies.map(name => lower(name)));
    const units = RATE_UNITS.filter(unit => known.has(lower(unit)));
    return units.length > 0 ? units : currencies.slice(0, 1);
}

/**
 * Price every currency of the graph in one unit, most valuable first within
 * the core and the other currencies; currencies without a rate come last
 * @param graph - Currency graph
 * @param unit - Unit to express the prices in (base unit)
 * @param core - Core currencies (base units, any case)
 * @returns The table
 *
 * @example
 * buildRateTable(graph, 'Diamond', getCoreCurrencies()).core[0]
 * // { currency: 'Netherite ingot', buy: 144, sell: 72, value: 102, via: [], crossed: false, isUnit: false }
 */
export function buildRateTable(graph: CurrencyGraph, unit: string, core: readonly string[]): RateTable {
    const coreKeys = new Set(core.map(name => lower(name)));
    const rows = graph.currencies.map(currency => toRow(graph, currency, unit));
    return {
        unit,
        core: sortByValue(rows.filter(row => coreKeys.has(lower(row.currency)))),
        other: sortByValue(rows.filter(row => !coreKeys.has(lower(row.currency)))),
    };
}

function toRow(graph: CurrencyGraph, currency: string, unit: string): RateRow {
    const quote = graph.quote(currency, unit);
    return {
        currency,
        buy: quote?.buy,
        sell: quote?.sell,
        value: quote?.mid,
        via: quote?.via ?? [],
        crossed: quote?.crossed ?? false,
        isUnit: lower(currency) === lower(unit),
    };
}

function sortByValue(rows: readonly RateRow[]): readonly RateRow[] {
    return rows.toSorted((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.currency.localeCompare(b.currency));
}

/**
 * Whether a rate goes through other currencies
 * @param rate - Row or quote
 * @param rate.via - Currencies passed through
 * @returns True for an estimate (≈)
 */
export function isEstimate(rate: { readonly via: readonly string[] }): boolean {
    return rate.via.length > 0;
}

/**
 * Explain where a rate comes from, for its tooltip
 * @param rate - Row or quote
 * @param rate.via - Currencies passed through
 * @param rate.crossed - Buy and sell crossed
 * @returns Tooltip text, or empty for a direct market
 *
 * @example
 * describeRateSource({ via: ['Emerald'], crossed: false })
 * // 'Estimate: no shop trades these two directly, so the rate goes through Emerald'
 */
export function describeRateSource(rate: { readonly via: readonly string[]; readonly crossed: boolean }): string {
    const parts: string[] = [];
    if (isEstimate(rate)) { parts.push(`Estimate: no shop trades these two directly, so the rate goes through ${rate.via.map(name => currencyDisplayName(name)).join(', ')}`); }
    if (rate.crossed) { parts.push('Some shops pay more than others ask, so both show the middle rate'); }
    return parts.join('. ');
}

/**
 * Format a rate for a column of numbers: no decimals from 100, one from 10,
 * two from 1, two significant digits below 1; below 10, within 2% of a
 * whole number it is that number
 * @param value - Rate, or undefined when no shop trades it
 * @returns Text, or a dash
 *
 * @example
 * formatRate(20736)  // '20,736'
 * formatRate(16.25)  // '16.3'
 * formatRate(2.287)  // '2.29'
 * formatRate(0.0069) // '0.0069'
 */
export function formatRate(value: number | undefined): string {
    if (value === undefined || !Number.isFinite(value) || value <= 0) { return '\u2014'; }
    const whole = Math.round(value);
    if (value < 10 && whole >= 1 && Math.abs(value - whole) <= SNAP_TOLERANCE * value) { return whole.toLocaleString('en-US'); }
    if (value >= 1) {
        return value.toLocaleString('en-US', { maximumFractionDigits: fractionDigits(value) });
    }
    return value.toLocaleString('en-US', { maximumSignificantDigits: 2 });
}

function fractionDigits(value: number): number {
    if (value >= 100) { return 0; }
    return value >= 10 ? 1 : 2;
}
