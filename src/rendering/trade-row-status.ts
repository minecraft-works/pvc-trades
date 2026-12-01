/**
 * Row state that comes from outside the trade: how its price compares
 * (deal column) and whether its item is on the watchlist.
 *
 * @module rendering/trade-row-status
 */

import { isEstimate } from '../search/deviation.js';
import type { DeviationResult } from '../search/index.js';
import { favoritesStore } from '../stores/index.js';
import { trendStore } from '../stores/trend-store.js';
import { formatTradeCostNames } from '../trade-cost.js';
import type { RowTrend, Trade } from '../types.js';
import { getPairKey, getPairPrice } from '../valuation/item-identity.js';
import type { DealDisplay } from './trade-cells.js';

/** Watchlist state of a row's item */
export interface FavoriteInfo {
    readonly isFavorite: boolean;
    readonly isDealAlert: boolean;
    readonly starClass: string;
}

/**
 * Map isGood to CSS class name
 * @param isGood - Whether the trade is a good deal
 * @returns CSS class name for the deviation cell
 */
function getDeviationClass(isGood?: boolean): string {
    if (isGood === undefined) {
        return '';
    }
    return isGood ? 'good-deal' : 'bad-deal';
}

/**
 * How the deal column shows a trade
 * @param t - Trade
 * @param deviation - Its price compared with other shops, if known
 * @returns Class, text and tooltip of the deal cell
 */
export function getDealDisplay(t: Trade, deviation: DeviationResult | undefined): DealDisplay {
    if (!deviation) {
        return { devClass: 'no-data', devText: '—', dealTitle: 'Not enough independent shops to judge this price' };
    }
    const dealTitle = deviation.basis === 'same-currency'
        ? `Compared with other shops selling ${t.resultName} for ${formatTradeCostNames(t)}`
        : `Estimate: too few shops sell ${t.resultName} for ${formatTradeCostNames(t)}, so this is converted from prices in other currencies. Not used for deals or alerts.`;
    const estimateClass = isEstimate(deviation) ? ' deal-estimate' : '';
    return { devClass: `${getDeviationClass(deviation.isGood)}${estimateClass}`, devText: deviation.text, dealTitle };
}

/**
 * The hourly price trend of a trade's pair, the same pair the trade details chart (ADR-029)
 * @param t - Trade
 * @returns The trend, or undefined for multi-cost trades and pairs without one
 */
export function getRowTrend(t: Trade): RowTrend | undefined {
    if (trendStore.isEmpty) { return undefined; }
    const pair = getPairPrice(t);
    return pair && trendStore.get(getPairKey(pair.resultName, pair.costName));
}

/**
 * Get favorite status info for a trade's result item
 *
 * Star is filled (active) when:
 * - Item is in favorites with NO threshold (watching at any price)
 * - Item is in favorites WITH threshold AND deviation meets threshold
 * @param t - Trade to evaluate favorite status for
 * @param getDeviation - Its price compared with other shops, only computed for watched items
 * @returns Favorite status flags and star CSS class for the trade
 */
export function getFavoriteInfo(t: Trade, getDeviation: () => DeviationResult | undefined): FavoriteInfo {
    const favorite = favoritesStore.get(t.resultName.toLowerCase());
    if (!favorite) {
        return { isFavorite: false, isDealAlert: false, starClass: 'favorite-star' };
    }

    const deviationResult = getDeviation();
    // Estimates across currencies never trigger a watchlist alert
    const deviationPercent = deviationResult && !isEstimate(deviationResult) ? deviationResult.percent : undefined;

    const threshold = favorite.maxDeviation;
    const isDealAlert = threshold !== undefined
        && deviationPercent !== undefined
        && deviationPercent <= threshold;

    const starActive = threshold === undefined || isDealAlert;
    return { isDealAlert, isFavorite: true, starClass: starActive ? 'favorite-star active' : 'favorite-star' };
}
