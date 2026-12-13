/**
 * Trend Store
 *
 * The price trend per pair over the last hour, 24 hours and 7 days (ADR-029),
 * as the trade rows show it, and the snapshot it is from. Filled by
 * app/history-updates.ts from the history Worker's `/trends`; empty until
 * then, without a history Worker, or after the trends got too old, so rows
 * show no arrows. The rows show the last hour, or the window of the price
 * change filter while it is on (ADR-023).
 *
 * @module stores/trend-store
 */

import { PRICE_TRENDS } from '../constants/thresholds.js';
import type { PriceWindow, RowTrend } from '../history/price-trend.js';
import type { TrendHistory } from '../search/price-window-availability.js';
import type { Trade } from '../types.js';
import { getPairKey, getPairPrice } from '../valuation/item-identity.js';
import type { PairPrices } from '../valuation/item-values.js';
import { blockConversionsStore } from './block-conversions-store.js';

/** Trend per pair key (`getPairKey()`), per window */
export type WindowTrends = Readonly<Record<PriceWindow, ReadonlyMap<string, RowTrend>>>;

/** No trends in any window */
export const NO_TRENDS: WindowTrends = { '1h': new Map(), '24h': new Map(), '7d': new Map() };

/** Holds the trend arrows per window and pair key */
class TrendStore {
    private trends: WindowTrends = NO_TRENDS;

    /** In-stock prices per pair of the current shop data, and each pair's cheapest price once asked for */
    private market: PairPrices = new Map();
    private readonly cheapest = new Map<string, number>();

    /** Snapshot time of the trends (unix seconds), undefined without any */
    snapshot: number | undefined;

    /** First snapshot of the history (unix seconds), undefined without trends or from a Worker that does not say */
    since: number | undefined;

    /** Whether the history Worker answered `/trends` (or failed to) at least once in this visit */
    settled = false;

    /** Note that `/trends` failed or brought nothing usable: the empty windows are then known to be empty */
    markSettled(): void {
        this.settled = true;
    }

    /**
     * Whether there are no trends (yet) in any window
     * @returns True until trends have arrived
     */
    get isEmpty(): boolean {
        return !this.has('1h') && !this.has('24h') && !this.has('7d');
    }

    /**
     * Whether a window has any trends: none before the history is that old,
     * or from a Worker that only sends the last hour
     * @param window - Window
     * @returns True when some pair moved over it
     */
    has(window: PriceWindow): boolean {
        return this.trends[window].size > 0;
    }

    /**
     * The trend of a pair
     * @param pairKey - `"<item>|<currency>"`, lowercase
     * @param window - Window, the last hour by default
     * @returns The trend, or undefined when the pair has none
     */
    get(pairKey: string, window: PriceWindow = '1h'): RowTrend | undefined {
        return this.trends[window].get(pairKey);
    }

    /**
     * The trend of a trade's pair, whichever offer of the pair it is: what
     * the trade details show, since they are about the pair
     * @param trade - Trade
     * @param window - Window
     * @returns The trend, or undefined for multi-cost trades and pairs without one
     */
    forPair(trade: Trade, window: PriceWindow): RowTrend | undefined {
        if (!this.has(window)) { return undefined; }
        const pair = getPairPrice(trade, blockConversionsStore.get());
        return pair && this.get(getPairKey(pair.resultName, pair.costName), window);
    }

    /**
     * The trend a trade's row shows: the pair's cheapest price moved, so only
     * the offers at that price carry it (a dearer offer of the pair did not
     * get cheaper or dearer, so it shows nothing and the price change filter
     * leaves it out)
     * @param trade - Trade
     * @param window - Window
     * @returns The trend, or undefined for dearer offers, multi-cost trades and pairs without one
     */
    forTrade(trade: Trade, window: PriceWindow): RowTrend | undefined {
        const trend = this.forPair(trade, window);
        const pair = trend && getPairPrice(trade, blockConversionsStore.get());
        if (!trend || !pair) { return undefined; }
        const cheapest = this.cheapestOf(getPairKey(pair.resultName, pair.costName));
        return cheapest !== undefined && pair.price <= cheapest * (1 + PRICE_TRENDS.SAME_PRICE_TOLERANCE) ? trend : undefined;
    }

    /**
     * Tell the store the in-stock prices of the current shop data, to know each pair's cheapest price
     * @param pairPrices - Prices per pair, in base units
     */
    setMarket(pairPrices: PairPrices): void {
        this.market = pairPrices;
        this.cheapest.clear();
    }

    private cheapestOf(pairKey: string): number | undefined {
        let cheapest = this.cheapest.get(pairKey);
        if (cheapest === undefined) {
            const prices = this.market.get(pairKey)?.map(entry => entry.price) ?? [];
            if (prices.length === 0) { return undefined; }
            cheapest = Math.min(...prices);
            this.cheapest.set(pairKey, cheapest);
        }
        return cheapest;
    }

    /**
     * How long the history is, to tell which windows have data yet
     * @returns Its start and latest snapshot, or undefined while not known
     */
    get history(): TrendHistory | undefined {
        return this.snapshot === undefined || this.since === undefined ? undefined : { since: this.since, to: this.snapshot };
    }

    /**
     * Replace all trends
     * @param trends - Trend per pair key, per window
     * @param snapshot - Their snapshot time, unix seconds; undefined when clearing
     * @param since - First snapshot of the history, unix seconds, if the Worker said
     */
    set(trends: WindowTrends, snapshot: number | undefined, since?: number): void {
        this.trends = trends;
        this.snapshot = snapshot;
        this.since = since;
        this.settled = true;
    }
}

/** Singleton trend store */
export const trendStore = new TrendStore();
