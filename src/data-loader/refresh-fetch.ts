/**
 * Shop data download for refreshes (loaded on demand with refresh-loader.ts):
 * tells unchanged data apart without re-processing it, and shares one
 * request between overlapping callers.
 *
 * @module data-loader/refresh-fetch
 */

import { getValidator, storedTime } from './data-source.js';

/**
 * Outcome of {@link fetchShopPayload}. `storedAt` is set when the service
 * worker answered with its stored copy (the network failed), see `storedTime()` in data-source.ts.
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
    /** Validator of the last processed data, see `getValidator()` in data-source.ts */
    readonly lastValidator: string | undefined;
    /** Body of the last processed data, compared when the validator differs or is missing */
    readonly lastPayload: string | undefined;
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
