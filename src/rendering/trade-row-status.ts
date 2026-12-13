/**
 * Row state that comes from outside the trade: how its price compares
 * (deal column) and whether its item is on the watchlist.
 *
 * @module rendering/trade-row-status
 */

import { PRICE_GRAPH } from '../constants/thresholds.js';
import { currencyDisplayName, formatAmount, getResultTitle } from '../formatting.js';
import type { PriceWindow, RowTrend } from '../history/price-trend.js';
import { type DealYardstick, type DeviationResult, isEstimate } from '../search/deviation.js';
import { favoritesStore } from '../stores/index.js';
import { trendStore } from '../stores/trend-store.js';
import { formatTradeCostNames } from '../trade-cost.js';
import type { Trade } from '../types.js';
import { CHEST_FULL_TITLE, type DealDisplay } from './trade-cells.js';

/** Watchlist state of a row's item */
export interface FavoriteInfo {
    readonly isFavorite: boolean;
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
 * The sentence for an offer judged against a cheaper currency (ADR-037)
 * @param t - Trade
 * @param yardstick - The cheaper currency and both prices in emeralds
 * @returns E.g. "Golden carrot is much cheaper in Emerald shops: about 0.49 em each. This offer: 2.5 em each."
 */
function getYardstickTitle(t: Trade, yardstick: DealYardstick): string {
    const cheaper = yardstick.gap >= PRICE_GRAPH.MUCH_CHEAPER_GAP ? 'much cheaper' : 'cheaper';
    return `${getResultTitle(t)} is ${cheaper} in ${currencyDisplayName(yardstick.currency)} shops: about ${formatAmount(yardstick.value)} em each. This offer: ${formatAmount(yardstick.offerValue)} em each.`;
}

/**
 * How the deal column shows a trade. A full chest (ADR-038) keeps its % but
 * without a colour: it can't be bought, so it is neither a deal nor a warning.
 * @param t - Trade
 * @param deviation - Its price compared with other shops, if known
 * @returns Class, text and tooltip of the deal cell
 */
export function getDealDisplay(t: Trade, deviation: DeviationResult | undefined): DealDisplay {
    const display = getPriceDisplay(t, deviation);
    return t.chestFull === true ? { ...display, devClass: 'chest-full', dealTitle: CHEST_FULL_TITLE } : display;
}

/**
 * How the deal column shows a trade's price
 * @param t - Trade
 * @param deviation - Its price compared with other shops, if known
 * @returns Class, text and tooltip of the deal cell
 */
function getPriceDisplay(t: Trade, deviation: DeviationResult | undefined): DealDisplay {
    if (!deviation) {
        return { devClass: 'no-data', devText: '—', dealTitle: 'Not enough independent shops to judge this price' };
    }
    const estimate = isEstimate(deviation);
    const item = getResultTitle(t);
    let dealTitle = `Compared with other shops selling ${item} for ${formatTradeCostNames(t)}`;
    if (deviation.yardstick) {
        dealTitle = `${getYardstickTitle(t, deviation.yardstick)}${estimate ? ' Estimate: few shops, so not used for deals or alerts.' : ''}`;
    } else if (estimate) {
        dealTitle = `Estimate: few shops sell ${item} for ${formatTradeCostNames(t)}, so this also uses prices in related markets. Not used for deals or alerts.`;
    }
    const estimateClass = estimate ? ' deal-estimate' : '';
    return { devClass: `${getDeviationClass(deviation.isGood)}${estimateClass}`, devText: deviation.text, dealTitle };
}

/**
 * The price trend a trade's row shows: only the offers at the pair's cheapest
 * price carry the change of that price (ADR-029)
 * @param t - Trade
 * @param window - The last hour, or the price change filter's window while it is on
 * @returns The trend, or undefined for dearer offers, multi-cost trades and pairs without one
 */
export function getRowTrend(t: Trade, window: PriceWindow): RowTrend | undefined {
    return trendStore.forTrade(t, window);
}

/**
 * Get favorite status info for a trade's result item: the star is filled for watched items
 * @param t - Trade to evaluate favorite status for
 * @returns Favorite status flag and star CSS class for the trade
 */
export function getFavoriteInfo(t: Trade): FavoriteInfo {
    const isFavorite = favoritesStore.has(t.resultName);
    return { isFavorite, starClass: isFavorite ? 'favorite-star active' : 'favorite-star' };
}
