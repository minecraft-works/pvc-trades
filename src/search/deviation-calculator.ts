/**
 * Deal % calculator (ADR-018, ADR-019, ADR-037). Runs where the prices are
 * calculated, in the shop data worker (ADR-032) or the pipeline's fallback on
 * the main thread; the page only looks the results up (deviation.ts).
 *
 * An offer is compared with its market's reference price: the median of the
 * same item paid in the same currency, nudged towards the price graph when
 * the market has few shops. When the item's market in another currency is
 * clearly cheaper in cash (at least `PRICE_GRAPH.MIN_SWITCH_GAP`), that market
 * is the yardstick instead. Offers that cannot be placed in a market (two-item
 * costs, mixed shulker boxes) fall back to an estimate in emerald values.
 *
 * @module search/deviation-calculator
 */

import { PRICE_GRAPH } from '../constants/thresholds.js';
import type { Trade } from '../types.js';
import { getPairKey, getPairPrice } from '../valuation/item-identity.js';
import { getRequiredShops } from '../valuation/statistics.js';
import { valueItemStack } from '../valuation/trade-input.js';
import type { Valuation } from '../valuation/valuation-model.js';
import type { ValuationSettings } from '../valuation/valuation-settings.js';
import type { DealYardstick, DeviationResult } from './deviation.js';

/** Price deviation display limits */
const DEVIATION = {
    MIN_PERCENT: -99,
    MAX_PERCENT: 999,
} as const;

/** What the deviation calculator reads from a {@link Valuation} */
export type DeviationInput = Pick<Valuation, 'getValue' | 'marketReferences' | 'tightRates' | 'yardsticks'>;

interface Judgement {
    /** Offer price / reference price: below 1 is cheaper than usual */
    readonly ratio: number;
    /** Not backed by enough independent shops: shown "≈", never a deal or an alert */
    readonly estimate: boolean;
    readonly yardstick?: DealYardstick;
}

/**
 * Create a deviation calculator for one set of prices.
 *
 * @param valuation - Prices of `buildValuation()`
 * @param settings - The valuation settings the prices were built with
 * @returns Function giving a trade's deviation, or undefined without data to judge it
 *
 * @example
 * const getDeviation = createDeviationCalculator(buildValuation(trades, settings), settings);
 * getDeviation(trade)?.text; // "+10%", "−5%" or "≈−40%"
 */
export function createDeviationCalculator(valuation: DeviationInput, settings: ValuationSettings): (trade: Readonly<Trade>) => Readonly<DeviationResult> | undefined {
    return trade => {
        const judgement = judgeInMarket(valuation, trade, settings) ?? judgeInEmeralds(valuation, trade, settings);
        return judgement && toResult(judgement);
    };
}

/**
 * Judge a single-cost offer against its market, or against the item's
 * clearly cheaper market in another currency
 * @param input - Prices
 * @param trade - Offer
 * @param settings - Valuation settings: the shops a trusted market needs
 * @returns Judgement, or undefined when the offer has no market the graph can say something about
 */
function judgeInMarket(input: DeviationInput, trade: Readonly<Trade>, settings: ValuationSettings): Judgement | undefined {
    const pair = getPairPrice(trade, settings.blockConversions);
    if (!pair) { return undefined; }
    const item = pair.resultName.toLowerCase();
    const currency = pair.costName.toLowerCase();
    const market = input.marketReferences.get(getPairKey(item, currency));
    if (!market) { return undefined; }
    const trusted = market.shops >= getRequiredShops(pair.resultName, settings);
    if (!trusted && !market.informed) { return undefined; }

    const rate = input.tightRates.get(currency);
    const yardstick = input.yardsticks.get(item);
    const ownValue = rate === undefined ? undefined : market.price * rate;
    if (ownValue === undefined || rate === undefined || !yardstick || yardstick.currency === currency
        || ownValue < yardstick.value * PRICE_GRAPH.MIN_SWITCH_GAP) {
        return { ratio: pair.price / market.price, estimate: !trusted };
    }
    const offerValue = pair.price * rate;
    return {
        ratio: offerValue / yardstick.value,
        estimate: !trusted || !yardstick.trusted,
        yardstick: { offerValue, currency: yardstick.currency, value: yardstick.value, gap: ownValue / yardstick.value },
    };
}

/**
 * Estimate by converting both sides to emeralds (ADR-019): for offers that
 * fit no single market, such as two-item costs and mixed shulker boxes
 * @param input - Prices
 * @param trade - Offer
 * @param settings - Valuation settings: the block conversions
 * @returns Estimate, or undefined if any side has no trusted value
 */
function judgeInEmeralds(input: DeviationInput, trade: Readonly<Trade>, settings: ValuationSettings): Judgement | undefined {
    const getValue = (name: string): number | undefined => input.getValue(name);
    // Shulker boxes count as their contents
    const item1Value = valueItemStack(trade.item1, getValue, settings.blockConversions);
    if (item1Value === undefined) { return undefined; }
    let totalCostValue = item1Value;
    if (trade.item2) {
        const item2Value = valueItemStack(trade.item2, getValue, settings.blockConversions);
        if (item2Value === undefined) { return undefined; }
        totalCostValue += item2Value;
    }
    const totalResultValue = valueItemStack(trade.resultItem, getValue, settings.blockConversions);
    return totalResultValue ? { ratio: totalCostValue / totalResultValue, estimate: true } : undefined;
}

/**
 * The deviation shown for a judgement
 * @param judgement - Ratio, whether it is an estimate, and the yardstick
 * @returns Deviation with percent and text ("+10%", "≈−5%")
 */
function toResult(judgement: Judgement): DeviationResult {
    const { ratio, estimate, yardstick } = judgement;
    const percent = Math.max(DEVIATION.MIN_PERCENT, Math.min(DEVIATION.MAX_PERCENT, Math.round((ratio - 1) * 100)));
    const prefix = estimate ? '≈' : '';
    let text = `${prefix}0%`;
    if (percent > 0) { text = `${prefix}+${String(percent)}%`; }
    if (percent < 0) { text = `${prefix}−${String(Math.abs(percent))}%`; }
    const isGood = percent === 0 ? undefined : percent < 0;
    const basis = estimate ? 'estimate' : 'market';
    return yardstick ? { ratio, percent, text, isGood, basis, yardstick } : { ratio, percent, text, isGood, basis };
}
