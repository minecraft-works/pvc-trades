/**
 * Service worker handling of the shop data (ADR-026). The first load of a
 * page gets the stored copy at once (the app then refreshes it); refreshes go
 * to the network first and fall back to the stored copy when the network
 * fails, times out or the server errors. Each new version of the data is
 * stored with the time it was stored.
 *
 * Pure apart from the injected fetch and store, so unit tests run it in Node.
 *
 * @module pwa/sw-cache
 */

import { PWA_STORED_AT_HEADER } from '../constants/pwa.js';

/** The bits of a `Cache` the shop data needs */
export interface DataStore {
    readonly match: (key: string) => Promise<Response | undefined>;
    readonly put: (key: string, response: Response) => Promise<void>;
}

/** Options for {@link respondWithShops} */
export interface ShopsResponseOptions {
    /** True for a refresh (`no-cache` request), false for a page's first load */
    readonly refresh: boolean;
    /** Fetches the request from the network */
    readonly fetch: () => Promise<Response>;
    readonly store: DataStore;
    /** Cache key of the stored copy */
    readonly key: string;
    /** Current time (epoch ms) */
    readonly now: () => number;
    /** Wait this long for the network before using the stored copy */
    readonly timeoutMs: number;
    /** Keeps the service worker alive until storing has finished */
    readonly waitUntil: (promise: Promise<unknown>) => void;
}

/**
 * Whether a request is a refresh. The app's first load uses a plain fetch
 * (`default`); its refreshes revalidate (`no-cache`).
 * @param cache - The request's cache mode
 * @returns True unless it's a plain fetch
 */
export function isRefresh(cache: RequestCache): boolean {
    return cache !== 'default';
}

/**
 * The version of a response body: its ETag (without the weak prefix that
 * compression adds) or else its Last-Modified date
 * @param headers - Response headers
 * @returns Version, or undefined if the response has none
 */
export function bodyVersion(headers: Headers): string | undefined {
    const etag = headers.get('etag');
    if (etag) { return etag.trim().replace(/^W\//, ''); }
    return headers.get('last-modified') ?? undefined;
}

/**
 * Whether a fresh body differs from the stored one; without both versions
 * that can't be told, so it counts as newer
 * @param stored - Version of the stored body
 * @param fresh - Version of the fresh body
 * @returns True when the fresh body should be stored
 */
export function isNewer(stored: string | undefined, fresh: string | undefined): boolean {
    return stored === undefined || fresh === undefined || stored !== fresh;
}

/**
 * The response to store, stamped with the time it was stored. The stamp also
 * tells the app that a response is the stored copy (src/data-loader/data-source.ts).
 * @param response - Network response (its body is passed on unread)
 * @param now - Current time (epoch ms)
 * @returns Response to put in the cache
 */
export function withStoredAt(response: Response, now: number): Response {
    const headers = new Headers(response.headers);
    // The stored copy is matched by its key alone
    headers.delete('vary');
    headers.set(PWA_STORED_AT_HEADER, String(now));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Settle with the promise, or reject once `ms` have passed
 * @param promise - Promise to wait for
 * @param ms - Time limit
 * @returns The promise's outcome within the limit
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { reject(new Error(`No response within ${String(ms)} ms`)); }, ms);
    });
    return Promise.race([promise, timeout]).finally(() => { clearTimeout(timer); });
}

/**
 * Store a fresh body unless the stored one is the same version. A failure
 * (quota exceeded) only means the copy isn't stored; the page has its data.
 * @param options - Store, key and clock
 * @param response - A copy of the network response
 */
async function storeIfNewer(options: ShopsResponseOptions, response: Response): Promise<void> {
    try {
        const stored = await options.store.match(options.key);
        if (stored && !isNewer(bodyVersion(stored.headers), bodyVersion(response.headers))) {
            // Not awaited: cancelling one copy of a body settles only once the page has read the other
            void response.body?.cancel();
            return;
        }
        await options.store.put(options.key, withStoredAt(response, options.now()));
    } catch (error) {
        console.warn('Could not store the shop data:', error);
    }
}

/**
 * Network first: the fresh data, stored for later. With a stored copy, that
 * copy answers when the network fails, takes longer than `timeoutMs` or the
 * server errors; an answer that comes after the timeout is still stored.
 * Without a copy there is nothing better than waiting for the network.
 * @param options - Fetch, store and timeout
 * @returns Response for the page (a network error without network or copy)
 */
async function networkFirst(options: ShopsResponseOptions): Promise<Response> {
    const network = options.fetch();
    // Handled below; this only keeps a failure during the cache lookup from counting as unhandled
    network.catch(() => { /* see below */ });
    const stored = await options.store.match(options.key);
    let response: Response;
    try {
        response = await (stored ? withTimeout(network, options.timeoutMs) : network);
    } catch {
        if (!stored) { return Response.error(); }
        options.waitUntil(network
            .then(late => (late.status === 200 ? storeIfNewer(options, late) : undefined))
            .catch(() => { /* the network failed: the stored copy stays */ }));
        return stored;
    }
    if (response.status >= 500) {
        return stored ?? response;
    }
    if (response.status === 200) {
        options.waitUntil(storeIfNewer(options, response.clone()));
    }
    return response;
}

/**
 * Answer a request for the shop data: on a page's first load the stored
 * copy if there is one, else (and on refreshes) network first.
 * @param options - The request kind, fetch, store, clock and timeout
 * @returns Response for the page
 */
export async function respondWithShops(options: ShopsResponseOptions): Promise<Response> {
    if (!options.refresh) {
        const stored = await options.store.match(options.key);
        if (stored) { return stored; }
    }
    return networkFirst(options);
}
