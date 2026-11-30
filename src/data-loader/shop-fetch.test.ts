import { describe, expect, test, vi } from 'vitest';

import { PWA_STORED_AT_HEADER } from '../constants.js';
import { fetchShopPayload, getValidator, reuseInFlight, type ShopFetchOptions } from './shop-fetch.js';

const URL = 'https://shops.example/data.json';
const BODY = '{"data":[]}';

function options(response: Response, overrides: Partial<ShopFetchOptions> = {}): ShopFetchOptions {
    return { url: URL, fetch: () => Promise.resolve(response), signal: new AbortController().signal, lastValidator: undefined, lastPayload: undefined, ...overrides };
}

describe('getValidator', () => {
    test('prefers the ETag, falls back to Last-Modified, and is undefined without either', () => {
        expect(getValidator(new Headers({ ETag: '"a"', 'Last-Modified': 'Mon' }))).toBe('etag:"a"');
        expect(getValidator(new Headers({ 'Last-Modified': 'Mon' }))).toBe('last-modified:Mon');
        expect(getValidator(new Headers())).toBeUndefined();
    });

    test('a weak ETag is the same version as the strong one', () => {
        expect(getValidator(new Headers({ ETag: 'W/"a"' }))).toBe(getValidator(new Headers({ ETag: '"a"' })));
    });
});

describe('fetchShopPayload', () => {
    test('revalidates with the server and passes the abort signal on', async () => {
        const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(new Response(BODY)));
        const signal = new AbortController().signal;
        await fetchShopPayload({ ...options(new Response(BODY)), fetch: fetchMock, signal });
        const init = fetchMock.mock.calls[0]?.[1];
        expect(init?.cache).toBe('no-cache');
        expect(init?.signal).toBe(signal);
    });

    test('returns the new body and its validator when the data changed', async () => {
        const result = await fetchShopPayload(options(new Response(BODY, { headers: { ETag: '"v2"' } }), { lastValidator: 'etag:"v1"' }));
        expect(result).toEqual({ kind: 'changed', payload: BODY, validator: 'etag:"v2"' });
    });

    test('an unchanged validator means unchanged data, without reading the body', async () => {
        const response = new Response(BODY, { headers: { ETag: '"v1"' } });
        const text = vi.spyOn(response, 'text');
        const result = await fetchShopPayload(options(response, { lastValidator: 'etag:"v1"' }));
        expect(result).toEqual({ kind: 'unchanged', validator: 'etag:"v1"' });
        expect(text).not.toHaveBeenCalled();
    });

    test('without validators, an identical body is unchanged', async () => {
        const result = await fetchShopPayload(options(new Response(BODY), { lastPayload: BODY }));
        expect(result).toEqual({ kind: 'unchanged', validator: undefined });
    });

    test('an identical body under a new validator is unchanged and hands back the new validator', async () => {
        const result = await fetchShopPayload(options(new Response(BODY, { headers: { ETag: '"v2"' } }), { lastValidator: 'etag:"v1"', lastPayload: BODY }));
        expect(result).toEqual({ kind: 'unchanged', validator: 'etag:"v2"' });
    });

    test('a changed body counts even when the validator was never seen before', async () => {
        const result = await fetchShopPayload(options(new Response('{"data":[1]}', { headers: { ETag: '"v2"' } }), { lastPayload: BODY }));
        expect(result.kind).toBe('changed');
    });

    test('an HTTP error is reported with its status', async () => {
        const result = await fetchShopPayload(options(new Response('nope', { status: 502 })));
        expect(result).toEqual({ kind: 'failed', status: 502 });
    });

    test("tells the service worker's stored copy (offline) apart from fresh data, changed or not", async () => {
        const storedAt = Date.now() - 60_000;
        const headers = { ETag: '"v1"', [PWA_STORED_AT_HEADER]: String(storedAt) };
        const unchanged = await fetchShopPayload(options(new Response(BODY, { headers }), { lastValidator: 'etag:"v1"' }));
        expect(unchanged).toEqual({ kind: 'unchanged', validator: 'etag:"v1"', storedAt: new Date(storedAt) });
        const changed = await fetchShopPayload(options(new Response(BODY, { headers })));
        expect(changed).toEqual({ kind: 'changed', payload: BODY, validator: 'etag:"v1"', storedAt: new Date(storedAt) });
        const fresh = await fetchShopPayload(options(new Response(BODY, { headers: { ETag: '"v1"' } })));
        expect(fresh.kind === 'changed' ? fresh.storedAt : 'not changed').toBeUndefined();
    });

    test('an aborted signal (poller stopped or timed out) aborts the request', async () => {
        const controller = new AbortController();
        const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => { reject(new Error('aborted')); });
        }));
        const result = fetchShopPayload({ url: URL, fetch: fetchMock, signal: controller.signal, lastValidator: undefined, lastPayload: undefined });
        controller.abort();
        await expect(result).rejects.toThrow('aborted');
    });
});

describe('reuseInFlight', () => {
    test('overlapping calls share one run, and a later call starts a new one', async () => {
        const fetchMock = vi.fn(() => Promise.resolve(new Response(BODY)));
        const refresh = reuseInFlight(() => fetchShopPayload({ url: URL, fetch: fetchMock, signal: new AbortController().signal, lastValidator: undefined, lastPayload: undefined }));
        const [first, second] = await Promise.all([refresh(), refresh()]);
        expect(second).toBe(first);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await refresh();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    test('a failed run does not block the next call', async () => {
        const task = vi.fn()
            .mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce('ok');
        const guarded = reuseInFlight(task);
        await expect(guarded()).rejects.toThrow('offline');
        await expect(guarded()).resolves.toBe('ok');
    });
});
