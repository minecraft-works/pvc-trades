/**
 * Price Trend
 *
 * Reading the recorded price history (ADR-029): a step series per pair, where
 * a point's median holds until the next point. Pure functions.
 *
 * @module history/price-trend
 */

import { PRICE_TRENDS } from '../constants/thresholds.js';

/**
 * How a pair's cheapest price moved over a window (the last hour, 24 hours or 7
 * days), as the trend arrow in a trade row shows it (ADR-029): on the offers
 * at that price only, and only for real moves (at least
 * `PRICE_TRENDS.FLAT_PCT`). Built by src/history/trends-client.ts.
 */
export interface RowTrend {
    readonly direction: 'up' | 'down';
    /** The change, rounded to a whole percent, e.g. 12 */
    readonly percent: number;
    /** As shown: the arrow and the change, e.g. "▼12%" */
    readonly text: string;
    /** Tooltip and accessible name, e.g. "Cheapest price down 12 % in the last hour – show price history" */
    readonly label: string;
}

/** A window the price trends are read over: the last hour, 24 hours or 7 days */
export type PriceWindow = '1h' | '24h' | '7d';

/**
 * Price history constants for the trade details (ADR-029). Not in
 * src/constants/thresholds.ts, which is in the initial bundle: only the history chunk
 * needs them (ADR-021). The 7-day window and the flat threshold are in
 * src/constants/thresholds.ts (`PRICE_TRENDS`): the trend arrows in the rows
 * (history/trends-client.ts, another chunk) use them too, and a module shared
 * by two chunks would be split into a third one, adding a preload map to the
 * initial bundle.
 */
export const HISTORY = {
    /** Days of history requested for the chart; the Worker snaps any value to 7, 30, 90 or 365 */
    DEFAULT_DAYS: 30,
    /** The trend compares the median now with the median this many days ago */
    TREND_DAYS: PRICE_TRENDS.DAYS,
    /** A trend smaller than this (percent, either way) reads as flat */
    TREND_FLAT_PCT: PRICE_TRENDS.FLAT_PCT,
    /** The window of the row trends: one hour, in days */
    HOUR_WINDOW_DAYS: 1 / 24,
    /** Longest time between two snapshots compared as one hour; the history Worker (trends.ts) has a copy */
    MAX_SNAPSHOT_GAP_S: 7200,
} as const;

/** One recorded change of a pair */
export interface HistoryPoint {
    /** Unix seconds, hour-aligned */
    readonly ts: number;
    /** Median currency units per item unit; undefined while the pair had no trusted median */
    readonly median: number | undefined;
    /** Lowest price; undefined while the pair had none */
    readonly min: number | undefined;
    /** In-stock offers */
    readonly offers: number;
    /** Independent shops */
    readonly shops: number;
}

/** How the price moved over a window */
export interface Trend {
    /** Change in percent, positive when the price went up */
    readonly changePct: number;
    readonly direction: 'up' | 'down' | 'flat';
    /** Price now */
    readonly latest: number;
    /** Lowest price in the window */
    readonly low: number;
    /** Highest price in the window */
    readonly high: number;
}

/** Which recorded price a trend follows: the market's median, or the cheapest offer (what a buyer pays) */
export type TrendMetric = 'median' | 'min';

/** Options for {@link trendOf} */
export interface TrendOptions {
    /** Unix seconds; defaults to the last point's time */
    readonly now?: number;
    /** Window length; defaults to {@link HISTORY.TREND_DAYS} */
    readonly windowDays?: number;
    /** Independent shops the latest point needs for a trend (default 1) */
    readonly minShops?: number;
    /** The price to follow (default the median) */
    readonly metric?: TrendMetric;
}

const SECONDS_PER_DAY = 86_400;

/**
 * The point that holds at a time
 * @param points - Points sorted by time
 * @param ts - Unix seconds
 * @returns The last point at or before `ts`, or undefined before the first
 */
function pointAt(points: readonly HistoryPoint[], ts: number): HistoryPoint | undefined {
    let found: HistoryPoint | undefined;
    for (const point of points) {
        if (point.ts > ts) { break; }
        found = point;
    }
    return found;
}

/**
 * The median that holds at a time
 * @param points - Points sorted by time
 * @param ts - Unix seconds
 * @returns Median, or undefined before the first point or while the pair had none
 *
 * @example
 * valueAt([{ ts: 0, median: 10, ... }, { ts: 3600, median: 12, ... }], 1800) // 10
 */
export function valueAt(points: readonly HistoryPoint[], ts: number): number | undefined {
    return pointAt(points, ts)?.median;
}

/**
 * How a price moved over the last days: the change from the price that
 * held at the window's start to the one that holds now. Used by the trade
 * details and, later, the watchlist.
 *
 * @param points - Points sorted by time
 * @param options - Time, window, evidence threshold and the price to follow
 * @returns The trend, or undefined with fewer than two prices, without a price at
 *          both ends of the window, or with too few independent shops now
 *
 * @example
 * trendOf(points, { now, windowDays: 7 }) // { changePct: -12, direction: 'down', latest: 13.2, low: 13.2, high: 15 }
 */
export function trendOf(points: readonly HistoryPoint[], options: TrendOptions = {}): Trend | undefined {
    const { metric = 'median' } = options;
    const series = points.flatMap((point) => {
        const value = point[metric];
        return value === undefined ? [] : [{ ts: point.ts, value }];
    });
    const last = points.at(-1);
    if (series.length < 2 || !last) { return undefined; }
    const { now = last.ts, windowDays = HISTORY.TREND_DAYS, minShops = 1 } = options;
    const start = now - windowDays * SECONDS_PER_DAY;
    const ends = windowEnds(points, { start, now, minShops, metric });
    if (!ends) { return undefined; }

    const inWindow = [ends.past, ...series.filter(point => point.ts > start && point.ts <= now).map(point => point.value)];
    const changePct = (ends.latest - ends.past) / ends.past * 100;
    return { changePct, direction: directionOf(changePct), latest: ends.latest, low: Math.min(...inWindow), high: Math.max(...inWindow) };
}

/** A window to read a trend over */
interface TrendWindow {
    /** Unix seconds */
    readonly start: number;
    /** Unix seconds */
    readonly now: number;
    /** Independent shops needed at the end */
    readonly minShops: number;
    readonly metric: TrendMetric;
}

/**
 * The prices at both ends of a window
 * @param points - Points sorted by time
 * @param window - Start, end, the shops needed at the end and the price to follow
 * @returns Both prices, or undefined when either is missing or the end has too few shops
 */
function windowEnds(points: readonly HistoryPoint[], window: TrendWindow): { readonly past: number; readonly latest: number } | undefined {
    const latest = pointAt(points, window.now);
    const past = pointAt(points, window.start)?.[window.metric];
    const now = latest?.[window.metric];
    if (latest === undefined || now === undefined || latest.shops < window.minShops || past === undefined || past <= 0) { return undefined; }
    return { past, latest: now };
}

/** A change over the last hour as shown: direction and whole percent */
export interface HourChange {
    readonly direction: 'up' | 'down';
    readonly percent: number;
}

/** Input of {@link hourChange} */
export interface HourChangeOptions {
    /** Latest snapshot of the history, unix seconds */
    readonly to: number;
    /** Snapshot of the row trends, unix seconds; undefined without any */
    readonly snapshot: number | undefined;
    /** The row's change, from the trends of `snapshot`; undefined while steady */
    readonly row: HourChange | undefined;
    /** Independent shops the latest point needs */
    readonly minShops: number;
}

/**
 * The change over the last hour to show beside a history, never from another
 * snapshot than the history's: the row's change when both are of the same
 * snapshot; when the history is newer (the row trends are about to follow),
 * the same reading from its points, unless more than one skipped snapshot
 * lies between (the Worker sends none over such a gap); else none.
 * @param points - The history's points, sorted by time
 * @param options - Snapshots, the row's change and the evidence threshold
 * @returns The change, or undefined when steady or unknown
 *
 * @example
 * hourChange(points, { to: 7200, snapshot: 7200, row: { direction: 'down', percent: 12 }, minShops: 2 }) // the row's
 */
export function hourChange(points: readonly HistoryPoint[], options: HourChangeOptions): HourChange | undefined {
    const { to, snapshot } = options;
    if (snapshot === undefined || to < snapshot || to - snapshot > HISTORY.MAX_SNAPSHOT_GAP_S) { return undefined; }
    if (to === snapshot) { return options.row; }
    const trend = trendOf(points, { now: to, minShops: options.minShops, windowDays: HISTORY.HOUR_WINDOW_DAYS, metric: 'min' });
    return trend && trend.direction !== 'flat' ? { direction: trend.direction, percent: Math.round(Math.abs(trend.changePct)) } : undefined;
}

function directionOf(changePct: number): Trend['direction'] {
    if (Math.abs(changePct) < HISTORY.TREND_FLAT_PCT) { return 'flat'; }
    return changePct > 0 ? 'up' : 'down';
}
