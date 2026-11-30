/**
 * Price history constants for the view in the trade details (ADR-029).
 * Kept out of src/constants.ts, which is in the initial bundle: they are
 * only needed once the trade details load the history chunk (ADR-021).
 *
 * @module history/history-constants
 */

/** Price history shown in the trade details */
export const HISTORY = {
    /** Days of history requested for the chart; the Worker snaps any value to 7, 30, 90 or 365 */
    DEFAULT_DAYS: 30,
    /** The trend compares the median now with the median this many days ago */
    TREND_DAYS: 7,
    /** A trend smaller than this (percent, either way) reads as flat */
    TREND_FLAT_PCT: 3,
    /** Fetched histories are reused for this long (the snapshot job runs hourly) */
    CLIENT_TTL_MS: 600_000,
} as const;
