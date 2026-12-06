/**
 * Download of the shop data for the snapshot job with a time and size bound,
 * so a stalled or runaway feed fails the step instead of holding it until the
 * workflow's time limit.
 * @module scripts/history/bounded-fetch
 */

import { SHOP_DATA_FETCH } from './job-constants.js';

/** Options for {@link fetchBoundedText} */
export interface BoundedFetchOptions {
    /** Whole download, body included; defaults to {@link SHOP_DATA_FETCH.TIMEOUT_MS} */
    readonly timeoutMs?: number;
    /** Largest body in bytes; defaults to {@link SHOP_DATA_FETCH.MAX_BYTES} */
    readonly maxBytes?: number;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
}

/**
 * GET a URL as text, failing on a non-OK status, a body over the limit (the
 * declared `Content-Length` is checked first, then the bytes actually streamed)
 * and a download that takes too long
 * @param url - URL
 * @param options - Time and size limits
 * @returns The body
 */
export async function fetchBoundedText(url: string, options: BoundedFetchOptions = {}): Promise<string> {
    const { timeoutMs = SHOP_DATA_FETCH.TIMEOUT_MS, maxBytes = SHOP_DATA_FETCH.MAX_BYTES } = options;
    const response = await (options.fetch ?? fetch)(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`${url} returned ${String(response.status)}`);
    }
    const tooLarge = new Error(`${url} is larger than ${String(maxBytes)} bytes`);
    const declared = Number(response.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
        await response.body?.cancel();
        throw tooLarge;
    }
    if (!response.body) { return ''; }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let received = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) { return text + decoder.decode(); }
        received += value.byteLength;
        if (received > maxBytes) {
            await reader.cancel();
            throw tooLarge;
        }
        text += decoder.decode(value, { stream: true });
    }
}
