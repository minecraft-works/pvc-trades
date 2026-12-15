/**
 * Shop data download for the initial load: the service worker's stored copy
 * at once (ADR-026), or the network when that copy can't be used. The
 * refreshes download with refresh-fetch.ts, loaded on demand.
 *
 * @module data-loader/shop-fetch
 */

import { getValidator, storedTime } from './data-source.js';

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
    /** See `getValidator()` in data-source.ts */
    readonly validator: string | undefined;
    /** When the service worker stored it, undefined for fresh data, see `storedTime()` in data-source.ts */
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
    const payload = await response.text();
    let data: T | undefined;
    try {
        data = await process(payload);
    } catch {
        // A body that isn't JSON: as unusable as invalid data
    }
    return data === undefined ? undefined : { payload, data, validator: getValidator(response.headers), storedAt: storedTime(response.headers, Date.now()) };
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
