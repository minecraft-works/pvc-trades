/**
 * Best-effort fetch of the 30-day smoothed reasonable market prices from
 * `GET /market-prices` on the history Worker (ADR-069). Never throws and never
 * blocks the shop data load when `historyUrl` is unset, offline, or slow:
 * returns `undefined` so the pipeline falls back seamlessly to live
 * `reasonablePrice`.
 *
 * @module data-loader/market-prices-fetch
 */

import type { MarketPriceMap } from '../valuation/market-price.js';

/** Short timeout so a slow or unreachable history Worker never holds up the initial render */
const FETCH_TIMEOUT_MS = 4000;

/** Minimal fetch function signature for injection in tests */
export type FetchLike = (input: string, init?: Readonly<RequestInit>) => Promise<Response>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

/**
 * Parse a `/market-prices` JSON body into a `MarketPriceMap`.
 * Returns `undefined` when invalid or empty.
 * @param body - Parsed JSON value
 * @returns Map of pair key to smoothed price, or undefined
 */
export function parseMarketPricesDocument(body: unknown): MarketPriceMap | undefined {
    if (!isRecord(body)) { return undefined; }
    const prices = body['prices'];
    if (!isRecord(prices)) { return undefined; }
    const map = new Map<string, number>();
    for (const [key, value] of Object.entries(prices)) {
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
            map.set(key, value);
        }
    }
    return map.size > 0 ? map : undefined;
}

/**
 * Fetch the smoothed market prices from the history Worker.
 * @param historyUrl - Configured `historyUrl` (optional)
 * @param fetchFunction - Fetch implementation
 * @param signal - Optional caller abort signal
 * @returns Map of pair key to smoothed price, or undefined on failure / empty
 */
export async function fetchMarketPrices(
    historyUrl: string | undefined,
    fetchFunction: FetchLike = (input, init) => fetch(input, init),
    signal?: Readonly<AbortSignal>
): Promise<MarketPriceMap | undefined> {
    if (!historyUrl) { return undefined; }
    const url = `${historyUrl.replace(/\/$/, '')}/market-prices`;
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); }, FETCH_TIMEOUT_MS);
    const onAbort = (): void => { controller.abort(); };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
        if (signal?.aborted) { return undefined; }
        const response = await fetchFunction(url, { signal: controller.signal });
        if (!response.ok) { return undefined; }
        return parseMarketPricesDocument(await response.json());
    } catch {
        return undefined;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
    }
}
