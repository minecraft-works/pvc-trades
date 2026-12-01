/**
 * Trends Client
 *
 * Fetches the hourly price moves of all pairs from the history Worker's
 * `/trends` (ADR-029), turns each into the arrow a trade row shows, and
 * fetches again soon after each hourly snapshot (snapshot-updates.ts) while
 * the page is visible. Loaded on demand after the first data load
 * (app/history-updates.ts), so it stays out of the initial bundle.
 *
 * @module history/trends-client
 */

import { z } from 'zod/mini';

import { PRICE_TRENDS } from '../constants.js';
import type { VisibilityPoller, VisibilitySource } from '../polling/visibility-poller.js';
import type { RowTrend } from '../types.js';
import { followSnapshots, serverTimeOf,type SnapshotAnswer } from './snapshot-updates.js';
import { TRENDS_SCHEDULE } from './trends-schedule.js';

/**
 * Response of `GET /trends`: change in percent per `"<item>|<currency>"` from
 * the snapshot `from` to the snapshot `to`. `from` is required: an answer
 * without it is from an older Worker that sent other changes.
 */
const TrendsSchema = z.looseObject({
    from: z.number(),
    to: z.number(),
    trends: z.record(z.string(), z.number()),
});

const ARROWS = { up: '▲', down: '▼' } as const;

/** The trends of one snapshot */
export interface TrendsUpdate {
    /** Snapshot time, unix seconds */
    readonly to: number;
    /** Arrow per pair key (`getPairKey()`), only for pairs that moved */
    readonly trends: ReadonlyMap<string, RowTrend>;
}

/** An answer of `/trends`, with the server's time (see {@link SnapshotAnswer}) */
export interface TrendsAnswer extends TrendsUpdate, SnapshotAnswer {}

/**
 * The arrow for a pair's change over the last hour: none below
 * {@link PRICE_TRENDS.FLAT_PCT}, else the percentage rounded to a whole
 * number, read the same way as the trends in the trade details
 * @param changePct - Change in percent, positive when the price went up
 * @returns Direction, text and label, or undefined while steady
 *
 * @example
 * toRowTrend(-12.3) // { direction: 'down', percent: 12, text: '▼12%', label: 'Price down 12 % in the last hour – show price history' }
 */
export function toRowTrend(changePct: number): RowTrend | undefined {
    if (Math.abs(changePct) < PRICE_TRENDS.FLAT_PCT) { return undefined; }
    const direction = changePct > 0 ? 'up' : 'down';
    const percent = Math.round(Math.abs(changePct));
    return { direction, percent, text: `${ARROWS[direction]}${String(percent)}%`, label: `Price ${direction} ${String(percent)} % in the last hour – show price history` };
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
        const parsed = TrendsSchema.safeParse(await response.json());
        if (!parsed.success) { return undefined; }
        const trends = new Map(Object.entries(parsed.data.trends).flatMap(([key, changePct]) => {
            const trend = toRowTrend(changePct);
            return trend ? [[key, trend] as const] : [];
        }));
        return { trends, to: parsed.data.to, serverTime: serverTimeOf(response) };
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
}

/**
 * Fetch the trends now and again after each snapshot, while the page is
 * visible; drop them once they are too old to stand for the last hour
 * (followSnapshots(), on the server's clock).
 * @param options - Worker URL, change callback and test seams
 * @returns The poller (started), to stop the updates
 */
export function startTrendUpdates(options: TrendUpdatesOptions): VisibilityPoller {
    return followSnapshots({
        load: () => fetchTrends(options.baseUrl, options.fetch),
        maxAgeMs: TRENDS_SCHEDULE.MAX_AGE_MS,
        onChange: (answer) => { options.onChange(answer && { to: answer.to, trends: answer.trends }); },
        ...(options.document && { document: options.document }),
        ...(options.now && { now: options.now }),
    });
}