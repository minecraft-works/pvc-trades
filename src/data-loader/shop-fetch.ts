/**
 * Shop data download for refreshes: tells unchanged data apart without
 * re-processing it, and shares one request between overlapping callers.
 *
 * @module data-loader/shop-fetch
 */

import { storedTime } from './data-source.js';

/**
 * Outcome of {@link fetchShopPayload}. `storedAt` is set when the service
 * worker answered with its stored copy (the network failed), see {@link storedTime}.
 */
export type ShopFetchResult =
    | { readonly kind: 'unchanged'; readonly validator: string | undefined; readonly storedAt: Readonly<Date> | undefined }
    | { readonly kind: 'changed'; readonly payload: string; readonly validator: string | undefined; readonly storedAt: Readonly<Date> | undefined }
    | { readonly kind: 'failed'; readonly status: number };

/** Options for {@link fetchShopPayload} */
export interface ShopFetchOptions {
    readonly url: string;
    /** Injected for tests; the browser's `fetch` in the app */
    readonly fetch: typeof fetch;
    /** Aborts the request, including the body download (poller stop or timeout) */
    readonly signal: AbortSignal;
    /** Validator of the last processed data, see {@link getValidator} */
    readonly lastValidator: string | undefined;
    /** Body of the last processed data, compared when the validator differs or is missing */
    readonly lastPayload: string | undefined;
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
 * Download the shop data, revalidating with the server (an unchanged list is
 * a 304 from the HTTP cache). Network errors and an aborted signal reject.
 * @param options - URL, fetch, abort signal and what was last processed
 * @returns Whether the data changed, with the new body if it did, and the response's validator
 */
export async function fetchShopPayload(options: ShopFetchOptions): Promise<ShopFetchResult> {
    const response = await options.fetch(options.url, {
        cache: 'no-cache',
        signal: options.signal,
    });
    if (!response.ok) {
        return { kind: 'failed', status: response.status };
    }

    const validator = getValidator(response.headers);
    const storedAt = storedTime(response.headers, Date.now());
    if (validator !== undefined && validator === options.lastValidator) {
        await response.body?.cancel();
        return { kind: 'unchanged', validator, storedAt };
    }

    const payload = await response.text();
    // Same body under a new validator: remember the validator so the next refresh can skip the body
    if (payload === options.lastPayload) {
        return { kind: 'unchanged', validator, storedAt };
    }
    return { kind: 'changed', payload, validator, storedAt };
}

/** Options for {@link fetchInitialShopData} */
export interface InitialShopFetchOptions<T> {
    readonly url: string;
    /** Injected for tests; the browser's `fetch` in the app */
    readonly fetch: typeof fetch;
    /** `default` lets the service worker answer with its stored copy at once (ADR-026); `no-cache` asks the network first */
    readonly cache: RequestCache;
    /** Processes a body: undefined or a rejection when it can't be used */
    readonly process: (payload: string) => Promise<T | undefined>;
}

/** Shop data of the initial load, see {@link fetchInitialShopData} */
export interface InitialShopData<T> {
    readonly payload: string;
    /** See {@link getValidator} */
    readonly validator: string | undefined;
    /** When the service worker stored it, undefined for fresh data, see {@link storedTime} */
    readonly storedAt: Readonly<Date> | undefined;
    readonly data: T;
}

/**
 * Read and process one shop data response
 * @param response - Response
 * @param process - See {@link InitialShopFetchOptions.process}
 * @returns The data, or undefined when the response or its body can't be used
 */
async function readShopResponse<T>(response: Response, process: (payload: string) => Promise<T | undefined>): Promise<InitialShopData<T> | undefined> {
    if (!response.ok) { return undefined; }
    try {
        const payload = await response.text();
        const data = await process(payload);
        return data === undefined ? undefined : { payload, data, validator: getValidator(response.headers), storedAt: storedTime(response.headers, Date.now()) };
    } catch (error) {
        console.warn('Unusable shop data:', error);
        return undefined;
    }
}

/**
 * Download and process the shop data for the initial load. When the service
 * worker's stored copy can't be processed, the network is asked (`no-cache`,
 * network first) rather than getting the same copy again.
 * @param options - URL, fetch, cache mode and processing
 * @returns The data, or undefined when it can't be loaded or processed
 */
export async function fetchInitialShopData<T>(options: InitialShopFetchOptions<T>): Promise<InitialShopData<T> | undefined> {
    const response = await options.fetch(options.url, { cache: options.cache });
    const data = await readShopResponse(response, options.process);
    if (data || options.cache !== 'default' || !storedTime(response.headers, Date.now())) { return data; }
    return readShopResponse(await options.fetch(options.url, { cache: 'no-cache' }), options.process);
}

/**
 * Wrap an async task so that calls made while it runs share that run
 * instead of starting another one (no overlapping refreshes). A call that
 * joins a running task does not pass on its arguments.
 * @param task - Task to guard
 * @returns The guarded task
 */
export function reuseInFlight<A extends readonly unknown[], T>(task: (...arguments_: A) => Promise<T>): (...arguments_: A) => Promise<T> {
    let inFlight: Promise<T> | undefined;
    return (...arguments_) => {
        inFlight ??= task(...arguments_).finally(() => { inFlight = undefined; });
        return inFlight;
    };
}
