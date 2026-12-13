/**
 * Deal % on the page (ADR-032): the shop data worker calculates every
 * trade's deviation (deviation-calculator.ts); the page only looks them up,
 * so the price graph and the calculation never load in the initial bundle.
 *
 * @module search/deviation
 */

import type { Trade } from '../types.js';

/**
 * The cheaper currency an offer was compared with, when another currency is
 * the yardstick of its Deal % (ADR-037)
 */
export interface DealYardstick {
    /** Lowercase valuation name of the currency */
    readonly currency: string;
    /** What one unit usually costs in that currency, in emeralds at the exchange rate */
    readonly value: number;
    /** What one unit costs in this offer, in emeralds at the exchange rate */
    readonly offerValue: number;
    /** How much dearer the item usually is in the offer's own currency (at least `PRICE_GRAPH.MIN_SWITCH_GAP`) */
    readonly gap: number;
}

/**
 * Result of a deviation calculation: the Deal % of a trade (ADR-018, ADR-037)
 */
export interface DeviationResult {
    /** The ratio of actual price to expected price (>1 = paying more) */
    readonly ratio: number;
    /** Percentage deviation, clamped to [-99, 999] for display */
    readonly percent: number;
    /** Display text like "+10%" or "−5%" */
    readonly text: string;
    /** True if good deal (negative deviation), false if bad, undefined if neutral */
    readonly isGood: boolean | undefined;
    /**
     * `market`: backed by enough independent shops of the offer's own market
     * (and of the yardstick's); `estimate`: a thin market leaning on the price
     * graph or on emerald values, shown as "≈" and never a deal (ADR-019, ADR-037)
     */
    readonly basis?: 'market' | 'estimate';
    /** The cheaper currency the offer was compared with, if not its own */
    readonly yardstick?: DealYardstick;
}

/** Deviations calculated by the shop data pipeline, in the order of the trades */
export interface KnownDeviations {
    readonly trades: readonly Trade[];
    readonly deviations: readonly (DeviationResult | undefined)[];
}

/**
 * Look up the deviations the pipeline calculated
 *
 * @param known - Trades and their deviations, or undefined before data is loaded
 * @returns Function giving a trade's deviation; undefined for unknown trades
 *
 * @example
 * const getDeviation = createDeviationLookup(data);
 * getDeviation(trade)?.text; // "+10%", "−5%" or "≈−40%"
 */
export function createDeviationLookup(known: KnownDeviations | undefined): (trade: Readonly<Trade>) => Readonly<DeviationResult> | undefined {
    const deviations = new Map<Readonly<Trade>, DeviationResult | undefined>();
    for (const [index, trade] of known?.trades.entries() ?? []) {
        deviations.set(trade, known?.deviations[index]);
    }
    return trade => deviations.get(trade);
}

/**
 * Whether a deviation is an estimate (a thin market) rather than a comparison
 * backed by enough independent shops
 * @param deviation - Deviation result
 * @returns True for estimates
 */
export function isEstimate(deviation: Readonly<DeviationResult>): boolean {
    return deviation.basis === 'estimate';
}

/**
 * Wrap a deviation lookup so estimates count as "no deviation". Used where
 * a shaky estimate must not trigger anything: the Deals filter (ADR-019).
 * @param getDeviation - Deviation lookup
 * @returns Lookup that only returns judgements backed by enough shops
 *
 * @example
 * const confident = confidentOnly(getDeviation);
 * confident(tradeWithOnlyAnEstimate); // undefined
 */
export function confidentOnly(
    getDeviation: (trade: Readonly<Trade>) => Readonly<DeviationResult> | undefined
): (trade: Readonly<Trade>) => Readonly<DeviationResult> | undefined {
    return trade => {
        const deviation = getDeviation(trade);
        return deviation && !isEstimate(deviation) ? deviation : undefined;
    };
}
