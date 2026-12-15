/**
 * Where the shop data came from, which version it is and how its age is
 * shown. The service worker (src/pwa/sw-cache.ts) stamps its stored copy with
 * the time it stored it; fresh responses never carry that header.
 *
 * @module data-loader/data-source
 */

import { PWA_SHOW_DATE_AFTER_MS, PWA_STORED_AT_HEADER } from '../constants/pwa.js';

/** What the freshness line says: updated, refresh failed, or offline with stored data */
export type FreshnessState = 'fresh' | 'stale' | 'offline';

/**
 * When the service worker stored this response, if it is its stored copy
 * (served because the network failed or, on a first load, to start at once)
 * @param headers - Response headers
 * @param now - Current time (epoch ms); a stored time in the future counts as now
 * @returns Time the copy was stored, or undefined for fresh data
 */
export function storedTime(headers: Headers, now: number): Readonly<Date> | undefined {
    // A missing header is 0 and a broken one NaN: neither is a stored copy
    const storedAt = Number(headers.get(PWA_STORED_AT_HEADER));
    return storedAt > 0 ? new Date(Math.min(storedAt, now)) : undefined;
}

/**
 * The response's cache validator: its ETag, or else its Last-Modified date.
 * The shops Worker exposes both to the page (CORS) and the browser cache
 * revalidates with them, so an unchanged validator means an unchanged body.
 * The weak prefix is dropped: Cloudflare weakens an ETag (`W/"…"`) whenever
 * it compresses a response, which doesn't change the data.
 * @param headers - Response headers
 * @returns A string identifying this version of the body, or undefined if there is none
 */
export function getValidator(headers: Headers): string | undefined {
    const etag = headers.get('etag');
    if (etag) { return `etag:${etag.trim().replace(/^W\//, '')}`; }
    const lastModified = headers.get('last-modified');
    return lastModified ? `last-modified:${lastModified}` : undefined;
}
/**
 * Format the time of the shop data: just the time, with the date when it is
 * older than `PWA_SHOW_DATE_AFTER_MS`
 * @param date - Time of the data
 * @param now - Current time (epoch ms)
 * @param locales - Locale (default: the browser's)
 * @returns E.g. "14:05" or "28 Nov, 14:05"
 */
export function formatDataTime(date: Readonly<Date>, now: number, locales?: string): string {
    const old = now - date.getTime() >= PWA_SHOW_DATE_AFTER_MS;
    return date.toLocaleString(locales, old
        ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
        : { hour: '2-digit', minute: '2-digit' });
}

/**
 * The freshness line under the search fields
 * @param state - Fresh, refresh failed, or offline
 * @param time - Formatted time of the data shown, see {@link formatDataTime}
 * @returns Text
 */
export function freshnessText(state: FreshnessState, time: string): string {
    const from = `data from ${time}`;
    switch (state) {
        case 'fresh': { return `Shop data updated ${time}`; }
        case 'stale': { return `Shop ${from} · refresh failed, retrying`; }
        case 'offline': { return `Offline · shop ${from}`; }
    }
}