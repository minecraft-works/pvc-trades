/**
 * Exchange Rate History Client (ADR-069)
 *
 * Fetches a currency pair's 30-day hourly exchange rate history from
 * `GET /rate-history` on the history Worker and converts it into sparkline
 * points for the selected side (`buy` or `sell`) and display scale.
 *
 * @module history/rate-history-client
 */

import * as v from 'valibot';

import type { RateSide } from '../valuation/rate-calculator.js';
import type { HistoryPoint } from './price-trend.js';

/** Fetched rate histories are reused for 10 minutes (snapshots run hourly) */
const CLIENT_TTL_MS = 600_000;
const SECONDS_PER_DAY = 86_400;

/** `[ts, buy|null, sell|null]` */
const RatePointSchema = v.strictTuple([v.number(), v.nullable(v.number()), v.nullable(v.number())]);

const RateHistorySchema = v.looseObject({
    start: v.optional(v.number()),
    end: v.optional(v.number()),
    points: v.array(RatePointSchema),
});

/** One recorded currency-graph snapshot point */
export interface RateHistoryPoint {
    readonly ts: number;
    readonly buy: number | undefined;
    readonly sell: number | undefined;
}

/** A currency pair's recorded Buy/Sell rate history over a window */
export interface RateHistory {
    /** Window start, unix seconds */
    readonly start: number;
    /** Latest snapshot, unix seconds */
    readonly end: number;
    readonly points: readonly RateHistoryPoint[];
}

/** Options for {@link fetchRateHistory} */
export interface FetchRateHistoryOptions {
    /** Base URL of the history Worker (`historyUrl` in config.json) */
    readonly baseUrl: string;
    /** Lowercase base-unit name of the source currency */
    readonly from: string;
    /** Lowercase base-unit name of the target currency */
    readonly to: string;
    readonly days: number;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
    /** Current time in milliseconds, injected for tests */
    readonly now?: number;
}

const cache = new Map<string, { readonly at: number; readonly history: Promise<RateHistory | undefined> }>();

async function request(url: string, options: FetchRateHistoryOptions, now: number): Promise<RateHistory | undefined> {
    try {
        const response = await (options.fetch ?? fetch)(url);
        if (!response.ok) { return undefined; }
        const parsed = v.safeParse(RateHistorySchema, await response.json());
        if (!parsed.success) { return undefined; }
        const points = parsed.output.points.map(([ts, buy, sell]) => ({
            ts,
            buy: buy ?? undefined,
            sell: sell ?? undefined,
        }));
        const end = parsed.output.end ?? Math.floor(now / 1000);
        return { end, points, start: parsed.output.start ?? end - options.days * SECONDS_PER_DAY };
    } catch {
        return undefined;
    }
}

/**
 * Fetch a currency pair's exchange rate history. Successful answers are cached
 * for {@link CLIENT_TTL_MS}; failures are not cached so the next click retries.
 * @param options - Worker URL, currency pair (base units), and window
 * @returns Rate history, or undefined when unreachable or invalid
 */
export async function fetchRateHistory(options: FetchRateHistoryOptions): Promise<RateHistory | undefined> {
    const url = new URL('rate-history', options.baseUrl);
    url.search = new URLSearchParams({ from: options.from, to: options.to, days: String(options.days) }).toString();
    const key = url.href;
    const now = options.now ?? Date.now();
    const hit = cache.get(key);
    if (hit && now - hit.at < CLIENT_TTL_MS) { return hit.history; }

    const history = request(key, options, now);
    cache.set(key, { at: now, history });
    const result = await history;
    if (!result) { cache.delete(key); }
    return result;
}

/**
 * Project a currency pair's Buy/Sell history onto `HistoryPoint[]` for
 * `buildSparkline()`, scaled for the source amount and block conversions.
 * @param points - Recorded rate points in base units
 * @param side - Selected side (`buy` or `sell`)
 * @param scale - Multiplier from base-unit rate to displayed value (`amount × fromSize / toSize`)
 * @returns Points compatible with `buildSparkline()` and `sampleSparkline()`
 */
export function toRateSparklinePoints(
    points: readonly RateHistoryPoint[],
    side: RateSide,
    scale: number
): readonly HistoryPoint[] {
    return points.map((point) => {
        const value = side === 'buy' ? point.buy : point.sell;
        return {
            ts: point.ts,
            median: value === undefined ? undefined : value * scale,
            min: undefined,
            offers: 0,
            shops: 0,
        };
    });
}
