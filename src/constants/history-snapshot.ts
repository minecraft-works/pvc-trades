/**
 * The hourly price history snapshot job (scripts/history-snapshot.ts, ADR-029, ADR-034).
 *
 * @module constants/history-snapshot
 */

/** The hourly snapshot job (scripts/history-snapshot.ts) */
export const HISTORY_SNAPSHOT = {
    /** A median that moved less than this fraction is not written again */
    MEDIAN_EPSILON: 0.005,
    /** More changed rows than this in one run fails the job instead of eating the D1 write quota */
    MAX_ROWS_PER_RUN: 20_000,
    /** Rows sent per D1 statement (as one JSON parameter) */
    ROWS_PER_STATEMENT: 500,
    /** Longer item or currency names are not recorded; the history Worker rejects them too */
    MAX_NAME_LENGTH: 128,
    /** A trade back after being gone this long (seconds) is new again; a shorter gap keeps its first sighting (ADR-034) */
    TRADE_RETURN_S: 86_400,
    /** Fewer in-stock trades than this share of the recorded ones looks like a broken feed: no trade is recorded */
    MIN_PRESENT_SHARE: 0.5,
    /** ...unless the feed was that small for this many snapshots in a row (this one included): the market shrank */
    SHRINK_ACCEPT_RUNS: 3,
    /** More new trades than this share of the in-stock ones is a re-keying or the first run: recorded as baseline, not new */
    MAX_NEW_SHARE: 0.5,
} as const;

/**
 * Version of the base-unit and valuation model behind the recorded prices. Bump
 * it when that model changes: the history
 * restarts, as older medians are not comparable. Bump it too when `getTradeKey()`
 * changes: the next snapshot records every trade under its new key as baseline,
 * not as new (ADR-034). workers/history/snapshot-answer.ts has a copy that must match.
 */
export const HISTORY_MODEL_VERSION = 1;
