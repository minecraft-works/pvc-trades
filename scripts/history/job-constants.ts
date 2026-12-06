/**
 * Limits of the hourly snapshot job's network calls (ADR-029). They live here
 * rather than in src/constants.ts because only the job uses them: the app's
 * initial bundle never sees them.
 * @module scripts/history/job-constants
 */

/** Fetching the shop data */
export const SHOP_DATA_FETCH = {
    /** The whole download, headers and body, must finish within this */
    TIMEOUT_MS: 60_000,
    /** A larger body (declared or streamed) is refused; the feed is ~2 MB */
    MAX_BYTES: 50 * 1024 * 1024,
} as const;

/** Calls to the D1 HTTP API */
export const D1_REQUEST = {
    /** One HTTP request, retries not included */
    TIMEOUT_MS: 30_000,
    /** Tries per statement or batch, the first included */
    MAX_ATTEMPTS: 4,
    /** Wait before the first retry; doubles per retry, then gets full jitter */
    RETRY_BASE_MS: 500,
    /** Longest wait before a retry, also the cap of a `Retry-After` */
    RETRY_MAX_MS: 15_000,
    /** Statements in one batch request: each carries up to ROWS_PER_STATEMENT rows as JSON, so this bounds the body */
    STATEMENTS_PER_BATCH: 10,
} as const;
