/**
 * Trends Client
 *
 * Fetches the price moves of all pairs over the last hour, 24 hours and 7
 * days from the history Worker's `/trends` (ADR-029), turns each into the
 * arrow a trade row shows, and fetches again soon after each hourly snapshot
 * (snapshot-updates.ts) while the page is visible. Loaded on demand after the
 * first data load (app/history-updates.ts), so it stays out of the initial bundle.
 *
 * @module history/trends-client
 */

import * as v from 'valibot';

import { PRICE_TRENDS } from '../constants/thresholds.js';
import type { VisibilityPoller, VisibilitySource } from '../polling/visibility-poller.js';
import type { WindowTrends } from '../stores/trend-store.js';
import type { PriceWindow, RowTrend } from './price-trend.js';
import { followSnapshots, serverTimeOf, type SnapshotAnswer } from './snapshot-updates.js';
import { TRENDS_SCHEDULE } from './trends-schedule.js';

/** Change in percent per `"<item>|<currency>"` */
const MovesSchema = v.record(v.string(), v.number());

/**
 * Response of `GET /trends`: the change from the snapshot `from` to the
 * snapshot `to` (the last hour) and, since shape 2, over the last 24 hours
 * and 7 days (`windows`). `from` is required: an answer without it is from an
 * older Worker that sent other changes. Without `windows` (a Worker before
 * shape 2) only the last hour has trends; without `since` (before shape 3)
 * it is not known from when the longer windows have data.
 */
const TrendsSchema = v.looseObject({
    from: v.number(),
    to: v.number(),
    since: v.optional(v.number()),
    trends: MovesSchema,
    windows: v.optional(v.looseObject({ '24h': v.optional(MovesSchema), '7d': v.optional(MovesSchema) })),
});

const ARROWS = { up: '▲', down: '▼' } as const;

/** A window in a row's label */
const WINDOW_WORDS: Readonly<Record<PriceWindow, string>> = { '1h': 'the last hour', '24h': 'the last 24 hours', '7d': 'the last 7 days' };

/** The trends of one snapshot */
export interface TrendsUpdate {
    /** Snapshot time, unix seconds */
    readonly to: number;
    /** First snapshot of the history, unix seconds; undefined from a Worker that does not say, or without any snapshot */
    readonly since?: number;
    /** Arrow per pair key (`getPairKey()`) per window, only for pairs that moved */
    readonly trends: WindowTrends;
}

/** An answer of `/trends`, with the server's time (see {@link SnapshotAnswer}) */
export interface TrendsAnswer extends TrendsUpdate, SnapshotAnswer {}

/**
 * The arrow for a pair's change over a window: none below
 * {@link PRICE_TRENDS.FLAT_PCT}, else the percentage rounded to a whole
 * number, read the same way as the trends in the trade details
 * @param changePct - Change in percent, positive when the price went up
 * @param window - Its window, the last hour by default
 * @returns Direction, text and label, or undefined while steady
 *
 * @example
 * toRowTrend(-12.3) // { direction: 'down', percent: 12, text: '▼12%', label: 'Cheapest price down 12 % in the last hour – show price history' }
 */
export function toRowTrend(changePct: number, window: PriceWindow = '1h'): RowTrend | undefined {
    if (Math.abs(changePct) < PRICE_TRENDS.FLAT_PCT) { return undefined; }
    const direction = changePct > 0 ? 'up' : 'down';
    const percent = Math.round(Math.abs(changePct));
    return {
        direction,
        percent,
        text: `${ARROWS[direction]}${String(percent)}%`,
        label: `Cheapest price ${direction} ${String(percent)} % in ${WINDOW_WORDS[window]} – show price history`,
    };
}

/**
 * The arrows of one window
 * @param moves - Change in percent per pair key, if the answer has the window
 * @param window - The window
 * @returns Arrow per pair key, only for real moves
 */
function toArrows(moves: Readonly<Record<string, number>> | undefined, window: PriceWindow): ReadonlyMap<string, RowTrend> {
    return new Map(Object.entries(moves ?? {}).flatMap(([key, changePct]) => {
        const trend = toRowTrend(changePct, window);
        return trend ? [[key, trend] as const] : [];
    }));
}

/**
 * Fetch the trends of all pairs. Revalidates with the Worker instead of
 * taking the browser's cached copy, which may be from the snapshot before.
 * @param baseUrl - Base URL of the history Worker (`historyUrl` in config.json)
 * @param send - Fetch, injected for tests
 * @returns The trends and server time, or undefined when the Worker is unreachable, fails or answers nonsense
 */
export async function fetchTrends(baseUrl: string, send: typeof fetch = fetch): Promise<TrendsAnswer | undefined> {
    try {
        const response = await send(new URL('trends', baseUrl).href, { cache: 'no-cache' });
        if (!response.ok) { return undefined; }
        const parsed = v.safeParse(TrendsSchema, await response.json());
        if (!parsed.success) { return undefined; }
        const { trends: hour, windows, to, since } = parsed.output;
        const trends = { '1h': toArrows(hour, '1h'), '24h': toArrows(windows?.['24h'], '24h'), '7d': toArrows(windows?.['7d'], '7d') };
        return { trends, to, ...(since !== undefined && since > 0 && { since }), serverTime: serverTimeOf(response) };
    } catch {
        return undefined;
    }
}
/** Options for {@link startTrendUpdates} */
export interface TrendUpdatesOptions {
    /** Base URL of the history Worker */
    readonly baseUrl: string;
    /** Called with the trends of each new snapshot, and with undefined when the ones shown got too old */
    readonly onChange: (update: TrendsUpdate | undefined) => void;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
    /** Injected for tests */
    readonly document?: VisibilitySource;
    /** Current time in milliseconds, injected for tests */
    readonly now?: () => number;
    /** Called after a fetch that brought no new trends (it failed, or the history is empty or old) */
    readonly onMiss?: () => void;
}

/**
 * Fetch the trends now and again after each snapshot, while the page is
 * visible; drop them once they are too old to stand for the last hour
 * (followSnapshots(), on the server's clock).
 * @param options - Worker URL, change callbacks and test seams
 * @returns The poller (started), to stop the updates
 */
export function startTrendUpdates(options: TrendUpdatesOptions): VisibilityPoller {
    return followSnapshots({
        load: () => fetchTrends(options.baseUrl, options.fetch),
        maxAgeMs: TRENDS_SCHEDULE.MAX_AGE_MS,
        onChange: (answer) => { options.onChange(answer && { to: answer.to, trends: answer.trends, ...(answer.since !== undefined && { since: answer.since }) }); },
        ...(options.onMiss && { onMiss: options.onMiss }),
        ...(options.document && { document: options.document }),
        ...(options.now && { now: options.now }),
    });
}