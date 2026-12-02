/**
 * Trends Schedule
 *
 * When the trend arrows fetch `/trends` again (ADR-029), and the new trades
 * `/new-trades` (ADR-034): soon after the next hourly snapshot should be in,
 * backing off while it isn't, and when the answers shown are too old. All
 * times are the server's (the client's clock corrected by the offset
 * snapshot-updates.ts measures), as snapshot times are. Pure; loaded with
 * the history clients, so its constants stay out of the initial bundle.
 *
 * @module history/trends-schedule
 */

/** Timing of the `/trends` and `/new-trades` fetches */
export const TRENDS_SCHEDULE = {
    /** Snapshots are hourly: the next one has the latest's time plus this */
    SNAPSHOT_INTERVAL_MS: 3_600_000,
    /**
     * A snapshot is stamped with its hour (:00), but the workflow runs at :17
     * and takes a few minutes, and `/trends` is cached for 5 minutes at most
     */
    SNAPSHOT_DELAY_MS: 1_320_000,
    /** First wait after an unchanged answer or a failure; doubles with each one after it */
    RETRY_MS: 600_000,
    /** Longest wait between fetches while the next snapshot is overdue */
    MAX_RETRY_MS: 1_800_000,
    /** Longest wait between fetches at all, so a wrong clock never holds the next one off for hours */
    MAX_WAIT_MS: 3_600_000,
    /** How often the visible page checks whether a fetch is due */
    CHECK_MS: 60_000,
    /** Trends of an older snapshot are dropped: the change they show is no longer the last hour's */
    MAX_AGE_MS: 7_200_000,
    /**
     * New trades of an older snapshot are dropped, back to the browser's own
     * comparison (ADR-034): the snapshot job has stopped, so they miss what is new since
     */
    NEW_TRADES_MAX_AGE_MS: 21_600_000,
} as const;

/** Input of {@link nextTrendsFetchAt} */
export interface TrendsFetchState {
    /** Snapshot time of the trends shown (unix seconds), undefined without any */
    readonly to: number | undefined;
    /** Current server time in milliseconds */
    readonly now: number;
    /** Fetches in a row that brought nothing new (an unchanged answer or a failure) */
    readonly misses: number;
}

/**
 * When to fetch the trends next: when the snapshot after `to` should be in,
 * or, when it is overdue, after a wait that doubles with every fetch that
 * brought nothing new (10, 20, 30, 30 … minutes); never more than an hour away
 * @param state - Snapshot shown, time and misses
 * @returns Time of the next fetch in milliseconds
 *
 * @example
 * // Snapshot of 12:00 shown, at 12:30: the 13:00 snapshot should be in at 13:22
 * nextTrendsFetchAt({ to: noon, now: noon * 1000 + 1_800_000, misses: 0 }) // 13:22
 */
export function nextTrendsFetchAt(state: TrendsFetchState): number {
    const { to, now, misses } = state;
    const expected = to === undefined ? 0 : to * 1000 + TRENDS_SCHEDULE.SNAPSHOT_INTERVAL_MS + TRENDS_SCHEDULE.SNAPSHOT_DELAY_MS;
    if (expected > now) { return Math.min(expected, now + TRENDS_SCHEDULE.MAX_WAIT_MS); }
    const wait = TRENDS_SCHEDULE.RETRY_MS * 2 ** Math.max(0, misses - 1);
    return now + Math.min(wait, TRENDS_SCHEDULE.MAX_RETRY_MS);
}

/**
 * Whether an answer is too old to show, e.g. after the tab was hidden or
 * while the snapshot job is late
 * @param to - Its snapshot time, unix seconds
 * @param now - Current server time in milliseconds
 * @param maxAgeMs - Oldest snapshot shown; defaults to {@link TRENDS_SCHEDULE.MAX_AGE_MS}, for the trends
 * @returns True when older than `maxAgeMs`
 */
export function isStaleTrend(to: number, now: number, maxAgeMs: number = TRENDS_SCHEDULE.MAX_AGE_MS): boolean {
    return now - to * 1000 > maxAgeMs;
}