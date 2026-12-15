/**
 * The service worker's names and timings (ADR-026), shared by the app and
 * the service worker (the only constants module it may import). The
 * app's side are single constants, not an object, so the minifier inlines them.
 *
 * @module constants/pwa
 */

/** Response header with the time (epoch ms) the service worker stored the shop data; only its stored copy has it */
export const PWA_STORED_AT_HEADER = 'X-PVC-Stored-At';

/** Shop data older than this shows its date as well as its time */
export const PWA_SHOW_DATE_AFTER_MS = 86_400_000;

/** Only the service worker uses these (src/pwa/service-worker.ts), so they stay out of the app's bundle */
export const SERVICE_WORKER = {
    /** A shop data refresh that gets no answer within this falls back to the stored copy */
    DATA_NETWORK_TIMEOUT_MS: 8000,
    /** App shell cache name, followed by the build's content hash */
    SHELL_CACHE_PREFIX: 'pvc-shell-',
    /** Cache with the last shop data; one entry that outlives app versions */
    DATA_CACHE: 'pvc-data-v1',
    /** Cache key of that entry, relative to the scope (never a real file) */
    DATA_CACHE_KEY: 'shop-data',
} as const;
