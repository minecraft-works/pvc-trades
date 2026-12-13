/**
 * Price History Client
 *
 * Fetches a pair's price history from the history Worker (ADR-029) and keeps
 * it for a while: the snapshot job only records once an hour.
 *
 * @module history/history-client
 */

import * as v from 'valibot';

import type { HistoryPoint } from './price-trend.js';

/** Fetched histories are reused for this long (the snapshot job runs hourly), unless the row trends are from a newer snapshot */
const CLIENT_TTL_MS = 600_000;

/** `[ts, median|null, min|null, offers, shops]` */
const PointSchema = v.strictTuple([v.number(), v.nullable(v.number()), v.nullable(v.number()), v.number(), v.number()]);

/** Response of `GET /history?item=…&currency=…` */
const PriceHistorySchema = v.looseObject({
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    points: v.array(PointSchema),
});

/** A pair's recorded medians over a window */
export interface PriceHistory {
    /** Window start, unix seconds */
    readonly from: number;
    /** Latest snapshot, unix seconds */
    readonly to: number;
    /** Points sorted by time; the first may be before `from` (the step that holds at the start) */
    readonly points: readonly HistoryPoint[];
}

/** Options for {@link fetchHistory} */
export interface FetchHistoryOptions {
    /** Base URL of the history Worker (`historyUrl` in config.json) */
    readonly baseUrl: string;
    /** Lowercase valuation name of the item */
    readonly item: string;
    /** Lowercase valuation name of the currency */
    readonly currency: string;
    readonly days: number;
    /**
     * Snapshot of the row trends: named in the URL (`at`), so neither the edge
     * cache nor this one answers with an older snapshot's history
     */
    readonly snapshot?: number | undefined;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
    /** Current time in milliseconds, injected for tests */
    readonly now?: number;
}

const SECONDS_PER_DAY = 86_400;

const cache = new Map<string, { readonly at: number; readonly history: Promise<PriceHistory | undefined> }>();

async function request(url: string, options: FetchHistoryOptions, now: number): Promise<PriceHistory | undefined> {
    try {
        const response = await (options.fetch ?? fetch)(url);
        if (!response.ok) { return undefined; }
        const parsed = v.safeParse(PriceHistorySchema, await response.json());
        if (!parsed.success) { return undefined; }
        const points = parsed.output.points.map(([ts, median, min, offers, shops]) =>
            ({ ts, offers, shops, median: median ?? undefined, min: min ?? undefined }));
        const to = parsed.output.to ?? Math.floor(now / 1000);
        return { to, points, from: parsed.output.from ?? to - options.days * SECONDS_PER_DAY };
    } catch {
        return undefined;
    }
}

/**
 * Fetch a pair's price history. Answers are reused for
 * {@link CLIENT_TTL_MS} per URL (so per `snapshot`); failures are
 * not reused, so the next call retries. With a `snapshot` the Worker answers
 * for its latest snapshot, sending an older `at` on to that one.
 * @param options - Worker URL, pair, window
 * @returns The history, or undefined when the Worker is unreachable, fails or answers nonsense
 */
export async function fetchHistory(options: FetchHistoryOptions): Promise<PriceHistory | undefined> {
    const url = new URL('history', options.baseUrl);
    url.search = new URLSearchParams({ item: options.item, currency: options.currency, days: String(options.days) }).toString();
    if (options.snapshot !== undefined) { url.searchParams.set('at', String(options.snapshot)); }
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
