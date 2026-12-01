/**
 * Price history constants for the view in the trade details (ADR-029).
 * Kept out of src/constants.ts, which is in the initial bundle: they are
 * only needed once the trade details load the history chunk (ADR-021).
 * The 7-day window and the flat threshold are in src/constants.ts
 * (`PRICE_TRENDS`): the trend arrows in the rows (history/trends-client.ts,
 * another chunk) use them too, and a module shared by two chunks would be
 * split into a third one, adding a preload map to the initial bundle.
 *
 * @module history/history-constants
 */

import { PRICE_TRENDS } from '../constants.js';

/** Price history shown in the trade details */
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
    /** Fetched histories are reused for this long (the snapshot job runs hourly), unless the row trends are from a newer snapshot */
    CLIENT_TTL_MS: 600_000,
} as const;
