/**
 * Deal % on the page (ADR-032): the shop data worker calculates every
 * trade's deviation (deviation-calculator.ts); the page only looks them up,
 * so the price graph and the calculation never load in the initial bundle.
 *
 * @module search/deviation
 */

import type { DeviationResult, Trade } from '../types.js';

export type { DeviationResult } from '../types.js';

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
