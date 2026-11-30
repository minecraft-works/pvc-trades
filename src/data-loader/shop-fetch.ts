/**
 * Shop data download for refreshes: tells unchanged data apart without
 * re-processing it, and shares one request between overlapping callers.
 *
 * @module data-loader/shop-fetch
 */

/** Outcome of {@link fetchShopPayload} */
export type ShopFetchResult =
    | { readonly kind: 'unchanged' }
    | { readonly kind: 'changed'; readonly payload: string; readonly validator: string | undefined }
    | { readonly kind: 'failed'; readonly status: number };

/** Options for {@link fetchShopPayload} */
export interface ShopFetchOptions {
    readonly url: string;
    /** Injected for tests; the browser's `fetch` in the app */
    readonly fetch: typeof fetch;
    /** Abort the request (including the body download) after this long */
    readonly timeoutMs: number;
    /** Validator of the last processed data, see {@link getValidator} */
    readonly lastValidator: string | undefined;
    /** Body of the last processed data, compared when there is no validator */
    readonly lastPayload: string | undefined;
}

/**
 * The response's cache validator: its ETag, or else its Last-Modified date.
 * The shops Worker exposes both to the page (CORS) and the browser cache
 * revalidates with them, so an unchanged validator means an unchanged body.
 * @param headers - Response headers
 * @returns A string identifying this version of the body, or undefined if there is none
 */
export function getValidator(headers: Headers): string | undefined {
    const etag = headers.get('etag');
    if (etag) { return `etag:${etag}`; }
    const lastModified = headers.get('last-modified');
    return lastModified ? `last-modified:${lastModified}` : undefined;
}

/**
 * Download the shop data, revalidating with the server (an unchanged list is
 * a 304 from the HTTP cache). Network errors and the timeout reject.
 * @param options - URL, fetch, timeout and what was last processed
 * @returns Whether the data changed, with the new body if it did
 */
export async function fetchShopPayload(options: ShopFetchOptions): Promise<ShopFetchResult> {
    const response = await options.fetch(options.url, {
        cache: 'no-cache',
        signal: AbortSignal.timeout(options.timeoutMs),
    });
    if (!response.ok) {
        return { kind: 'failed', status: response.status };
    }

    const validator = getValidator(response.headers);
    if (validator !== undefined && validator === options.lastValidator) {
        await response.body?.cancel();
        return { kind: 'unchanged' };
    }

    const payload = await response.text();
    if (payload === options.lastPayload) {
        return { kind: 'unchanged' };
    }
    return { kind: 'changed', payload, validator };
}

/**
 * Wrap an async task so that calls made while it runs share that run
 * instead of starting another one (no overlapping refreshes).
 * @param task - Task to guard
 * @returns The guarded task
 */
export function reuseInFlight<T>(task: () => Promise<T>): () => Promise<T> {
    let inFlight: Promise<T> | undefined;
    return () => {
        inFlight ??= task().finally(() => { inFlight = undefined; });
        return inFlight;
    };
}
