/**
 * Rate Calculator
 *
 * The exchange rates dialog as a calculator (ADR-019): "[amount] [source] is
 * worth", and under it every other currency with what that amount is worth in
 * it, one number per row. The source is what changes hands; a row's currency
 * is what it is paid in. The direction is the same for every row, whichever
 * way the shops list the trade:
 *
 * - **Buying** (what shops ask): how much of the row's currency shops ask for
 *   the source amount, so what you pay to buy it:
 *   `amount × graph.quote(source, row).buy`. 1 Netherite ingot is worth
 *   144 Diamond: shops sell a netherite ingot for 144 diamonds.
 * - **Selling** (what shops pay): how much of the row's currency shops pay for
 *   the source amount, so what you get when you sell it:
 *   `amount × graph.quote(source, row).sell`. 1 Netherite ingot is worth
 *   85.5 Diamond: shops buy a netherite ingot for 85.5 diamonds.
 *
 * Selling is never above Buying (the graph shows a crossed market's mid rate
 * on both sides). Shops that sell diamonds for 8 Bb coins ask 8 Bb coins for
 * 1 Diamond (Buying), and while no shop pays Bb coins for diamonds, Selling is
 * "—". The blocks people pay with (core_currencies.json) are rows of their
 * own, exactly 9 of their base: 1 Netherite ingot = 16 Diamond block. A rate
 * that goes through other currencies is an estimate (≈).
 *
 * @module valuation/rate-calculator
 */

import { currencyDisplayName, SNAP_TOLERANCE } from '../formatting.js';
import type { BlockConversions } from './block-conversions.js';
import type { CurrencyGraph } from './currency-graph.js';
import { toBaseUnit } from './item-identity.js';
import { getBlockOf } from './rate-presentation.js';

/** Buying: what shops ask for the source; selling: what they pay for it */
export type RateSide = 'buy' | 'sell';

/** The calculator's question: what is this amount of the source worth */
export interface RateQuestion {
    /** Currency or block that changes hands */
    readonly source: string;
    /** How many of it, more than 0 */
    readonly amount: number;
    readonly side: RateSide;
}

/** What the source amount is worth in one currency */
export interface Equivalent {
    /** Currency or block the row is in */
    readonly currency: string;
    /** How many of it, or undefined without shops on this side */
    readonly value: number | undefined;
    /** The rate goes through other currencies (≈) */
    readonly estimate: boolean;
    /** Where the rate comes from, for its tooltip; empty for a direct market */
    readonly explanation: string;
}

/** Every other currency: the core currencies, then the server's own (coins, certificates) */
export interface Equivalents {
    readonly core: readonly Equivalent[];
    readonly other: readonly Equivalent[];
}

/** How a value reads: a number, a fraction, "1 per X" below 1, or a dash without shops */
const KIND = { AMOUNT: 'amount', FRACTION: 'fraction', RATIO: 'ratio', NONE: 'none' } as const;

/** How a value reads, and its text */
export interface EquivalentText {
    readonly kind: (typeof KIND)[keyof typeof KIND];
    readonly text: string;
}

/** The source offered first */
const DEFAULT_SOURCE = 'Diamond';

/** Fractions below 1 that read better than "1 per X" */
const FRACTIONS: readonly (readonly [number, string])[] = [[1 / 2, '½'], [1 / 3, '⅓'], [2 / 3, '⅔'], [1 / 4, '¼'], [3 / 4, '¾']];

const NONE = '\u2014';

/** Relative difference below which two values in base units are the same (a block and its base) */
const SAME_VALUE = 1e-9;

const lower = (name: string): string => name.toLowerCase();

/** The currencies the calculator offers and how to read them */
export interface RateLists {
    /** Currencies and blocks offered (see {@link listRateCurrencies}) */
    readonly currencies: readonly string[];
    /** Core currencies in base units; the others go in `other` */
    readonly core: readonly string[];
    /** Block conversions (valuation settings) */
    readonly blockConversions: Readonly<BlockConversions>;
}

/**
 * Every currency the calculator offers, in the graph's order (core first):
 * each currency, preceded by its block when people pay with that block
 * @param graph - Currency graph
 * @param coreBlocks - The core currencies as configured, blocks included (core_currencies.json)
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Currency and block names
 *
 * @example
 * listRateCurrencies(graph, ['Netherite Ingot', 'Diamond Block', 'Diamond'], settings.blockConversions)
 * // ['Netherite ingot', 'Diamond block', 'Diamond', 'Emerald', 'Bb coin [loyalty 10]']
 */
export function listRateCurrencies(
    graph: CurrencyGraph,
    coreBlocks: readonly string[],
    blockConversions: Readonly<BlockConversions>
): readonly string[] {
    const paidWith = new Set(coreBlocks.map(name => lower(name)));
    return graph.currencies.flatMap(currency => {
        const block = getBlockOf(currency, blockConversions);
        return block && paidWith.has(lower(block.name)) ? [block.name, currency] : [currency];
    });
}

/**
 * The source to start with: the one used last, else Diamond, else the first currency
 * @param currencies - Currencies offered
 * @param last - Source used last, if any
 * @returns Source
 */
export function pickSource(currencies: readonly string[], last: string | undefined): string {
    if (last !== undefined && currencies.includes(last)) { return last; }
    return currencies.includes(DEFAULT_SOURCE) ? DEFAULT_SOURCE : currencies[0] ?? '';
}

/**
 * What an amount of the source is worth in every other currency, on one side
 * (see the module's semantics). Each group is ordered most valuable currency
 * first, which is the smallest value first (in base units, so a block stays
 * just above its base); currencies without shops on this side come last.
 * @param graph - Currency graph
 * @param question - Source, amount and side
 * @param lists - Currencies offered and the core currencies (base units)
 * @param lists.currencies - Currencies and blocks offered (see {@link listRateCurrencies})
 * @param lists.core - Core currencies in base units; the others go in `other`
 * @param lists.blockConversions - Block conversions (valuation settings)
 * @returns The rows, without the source itself
 *
 * @example
 * calculateEquivalents(graph, { source: 'Netherite ingot', amount: 1, side: 'buy' }, lists).core
 * // [{ currency: 'Diamond block', value: 16, … }, { currency: 'Diamond', value: 144, … }, …]
 */
export function calculateEquivalents(graph: CurrencyGraph, question: RateQuestion, lists: RateLists): Equivalents {
    const coreKeys = new Set(lists.core.map(name => lower(name)));
    const sourceBase = lower(toBaseUnit(question.source, 1, lists.blockConversions).name);
    const rows = lists.currencies
        .filter(currency => lower(toBaseUnit(currency, 1, lists.blockConversions).name) !== sourceBase)
        .map(currency => toEquivalent(graph, question, toBaseUnit(currency, 1, lists.blockConversions).amount, currency));
    const isCore = (row: SortedRow): boolean => coreKeys.has(lower(toBaseUnit(row.equivalent.currency, 1, lists.blockConversions).name));
    return {
        core: sortByValue(rows.filter(row => isCore(row))),
        other: sortByValue(rows.filter(row => !isCore(row))),
    };
}

/** A row and what it is ordered by */
interface SortedRow {
    readonly equivalent: Equivalent;
    /** Mid rate in base units: the same for a block and its base */
    readonly mid: number | undefined;
    /** Base units in one of the row's currency: 9 for a block */
    readonly size: number;
}

function toEquivalent(graph: CurrencyGraph, question: RateQuestion, size: number, currency: string): SortedRow {
    const quote = graph.quote(question.source, currency);
    const rate = quote?.[question.side];
    const estimate = quote !== undefined && isEstimate(quote);
    return {
        equivalent: {
            currency,
            value: rate === undefined ? undefined : rate * question.amount,
            estimate: rate !== undefined && estimate,
            explanation: quote && rate !== undefined ? describeRateSource(quote) : '',
        },
        mid: quote === undefined ? undefined : quote.mid * size,
        size,
    };
}

/**
 * Most valuable first by the value shown, in base units so a block stays
 * just above its base; rows without a value last, by their mid rate
 * @param rows - Rows
 * @returns Rows in order
 */
function sortByValue(rows: readonly SortedRow[]): readonly Equivalent[] {
    const key = (row: SortedRow): number => {
        const { value } = row.equivalent;
        return (value === undefined ? row.mid : value * row.size) ?? Number.POSITIVE_INFINITY;
    };
    const rank = (row: SortedRow): number => (row.equivalent.value === undefined ? 1 : 0);
    const byKey = (a: SortedRow, b: SortedRow): number => {
        const [keyA, keyB] = [key(a), key(b)];
        return Math.abs(keyA - keyB) <= SAME_VALUE * Math.max(keyA, keyB) ? 0 : keyA - keyB;
    };
    return rows
        .toSorted((a, b) => rank(a) - rank(b) || byKey(a, b) || b.size - a.size
            || a.equivalent.currency.localeCompare(b.equivalent.currency))
        .map(row => row.equivalent);
}

/**
 * Whether a rate goes through other currencies
 * @param rate - Quote
 * @param rate.via - Currencies passed through
 * @returns True for an estimate (≈)
 */
function isEstimate(rate: { readonly via: readonly string[] }): boolean {
    return rate.via.length > 0;
}

/**
 * Explain where a rate comes from, for its tooltip
 * @param rate - Quote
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
    if (rate.crossed) { parts.push('Some shops pay more than others ask, so Buying and Selling show the middle rate'); }
    return parts.join('. ');
}

/**
 * Format a number of at least 1: thousands separators and no decimals from
 * 100, one decimal from 10, two from 1; below 10, within 2% of a whole
 * number it is that number
 * @param value - Number, at least 1
 * @returns Text
 *
 * @example
 * formatRate(20736) // '20,736'
 * formatRate(16.25) // '16.3'
 * formatRate(2.287) // '2.29'
 */
export function formatRate(value: number): string {
    const whole = Math.round(value);
    if (value < 10 && whole >= 1 && Math.abs(value - whole) <= SNAP_TOLERANCE * value) { return whole.toLocaleString('en-US'); }
    if (value >= 1) { return value.toLocaleString('en-US', { maximumFractionDigits: fractionDigits(value) }); }
    return value.toLocaleString('en-US', { maximumSignificantDigits: 2 });
}

function fractionDigits(value: number): number {
    if (value >= 100) { return 0; }
    return value >= 10 ? 1 : 2;
}

/**
 * How a row's value reads, never as a long decimal: from 1 as a number
 * (see {@link formatRate}); below 1 as ½, ⅓, ⅔, ¼ or ¾ when it is one of
 * those, otherwise turned round as "1 per X": X of the source buys (or
 * fetches) 1 of the row's currency
 * @param value - What the source amount is worth, or undefined without shops
 * @param amount - The source amount
 * @returns Kind and text
 *
 * @example
 * formatEquivalent(20880, 1)    // { kind: 'amount', text: '20,880' }
 * formatEquivalent(0.5, 1)      // { kind: 'fraction', text: '½' }
 * formatEquivalent(1 / 144, 1)  // { kind: 'ratio', text: '1 per 144' }
 * formatEquivalent(0.07, 10)    // { kind: 'ratio', text: '1 per 143' }
 */
export function formatEquivalent(value: number | undefined, amount: number): EquivalentText {
    if (value === undefined || !Number.isFinite(value) || value <= 0) { return { kind: KIND.NONE, text: NONE }; }
    if (value >= 1 || 1 - value <= SNAP_TOLERANCE * value) { return { kind: KIND.AMOUNT, text: formatRate(Math.max(value, 1)) }; }
    const fraction = FRACTIONS.find(([part]) => Math.abs(value - part) <= SNAP_TOLERANCE * part);
    if (fraction) { return { kind: KIND.FRACTION, text: fraction[1] }; }
    const per = amount / value;
    return per >= 1 ? { kind: KIND.RATIO, text: `1 per ${formatRate(per)}` } : { kind: KIND.AMOUNT, text: formatRate(value) };
}

/**
 * A row's value in words, for its tooltip and the live region: what "1 per X" means
 * @param row - Row
 * @param question - Source and amount
 * @returns e.g. "144 Diamond", "about 2,592 Emerald", "1 Netherite ingot for every 85.5 Diamond", "Bb coin: no shops"
 */
export function describeEquivalent(row: Equivalent, question: RateQuestion): string {
    const name = currencyDisplayName(row.currency);
    const shown = formatEquivalent(row.value, question.amount);
    const about = row.estimate ? 'about ' : '';
    if (row.value === undefined || shown.kind === KIND.NONE) { return `${name}: no shops`; }
    if (shown.kind === KIND.RATIO) {
        return `${about}1 ${name} for every ${formatRate(question.amount / row.value)} ${currencyDisplayName(question.source)}`;
    }
    return `${about}${shown.text} ${name}`;
}

/**
 * The calculator's answer in one sentence, for the live region: the source and its first two rows
 * @param question - Source, amount and side
 * @param rows - Rows in order
 * @returns e.g. "Buying: 1 Netherite ingot is worth 16 Diamond block, 144 Diamond"
 */
export function describeAnswer(question: RateQuestion, rows: readonly Equivalent[]): string {
    const side = question.side === 'buy' ? 'Buying' : 'Selling';
    const first = rows.slice(0, 2).map(row => describeEquivalent(row, question));
    return `${side}: ${formatRate(question.amount)} ${currencyDisplayName(question.source)} is worth ${first.join(', ')}`;
}
