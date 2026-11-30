import { describe, expect, test, vi } from 'vitest';

import { fetchShopPayload, getValidator, reuseInFlight, type ShopFetchOptions } from './shop-fetch.js';

const URL = 'https://shops.example/data.json';
const BODY = '{"data":[]}';

function options(response: Response, overrides: Partial<ShopFetchOptions> = {}): ShopFetchOptions {
    return { url: URL, fetch: () => Promise.resolve(response), timeoutMs: 1000, lastValidator: undefined, lastPayload: undefined, ...overrides };
}

describe('getValidator', () => {
    test('prefers the ETag, falls back to Last-Modified, and is undefined without either', () => {
        expect(getValidator(new Headers({ ETag: '"a"', 'Last-Modified': 'Mon' }))).toBe('etag:"a"');
        expect(getValidator(new Headers({ 'Last-Modified': 'Mon' }))).toBe('last-modified:Mon');
        expect(getValidator(new Headers())).toBeUndefined();
    });
});

describe('fetchShopPayload', () => {
    test('revalidates with the server and passes an abort signal for the timeout', async () => {
        const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(new Response(BODY)));
        await fetchShopPayload({ ...options(new Response(BODY)), fetch: fetchMock });
        const init = fetchMock.mock.calls[0]?.[1];
        expect(init?.cache).toBe('no-cache');
        expect(init?.signal).toBeInstanceOf(AbortSignal);
    });

    test('returns the new body and its validator when the data changed', async () => {
        const result = await fetchShopPayload(options(new Response(BODY, { headers: { ETag: '"v2"' } }), { lastValidator: 'etag:"v1"' }));
        expect(result).toEqual({ kind: 'changed', payload: BODY, validator: 'etag:"v2"' });
    });

    test('an unchanged validator means unchanged data, without reading the body', async () => {
        const response = new Response(BODY, { headers: { ETag: '"v1"' } });
        const text = vi.spyOn(response, 'text');
        const result = await fetchShopPayload(options(response, { lastValidator: 'etag:"v1"' }));
        expect(result).toEqual({ kind: 'unchanged' });
        expect(text).not.toHaveBeenCalled();
    });

    test('without validators, an identical body is unchanged', async () => {
        const result = await fetchShopPayload(options(new Response(BODY), { lastPayload: BODY }));
        expect(result).toEqual({ kind: 'unchanged' });
    });

    test('a changed body counts even when the validator was never seen before', async () => {
        const result = await fetchShopPayload(options(new Response('{"data":[1]}', { headers: { ETag: '"v2"' } }), { lastPayload: BODY }));
        expect(result.kind).toBe('changed');
    });

    test('an HTTP error is reported with its status', async () => {
        const result = await fetchShopPayload(options(new Response('nope', { status: 502 })));
        expect(result).toEqual({ kind: 'failed', status: 502 });
    });

    test('a request that takes too long is aborted', async () => {
        const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => { reject(new Error('aborted')); });
        }));
        await expect(fetchShopPayload({ url: URL, fetch: fetchMock, timeoutMs: 10, lastValidator: undefined, lastPayload: undefined }))
            .rejects.toThrow();
    });
});

describe('reuseInFlight', () => {
    test('overlapping calls share one run, and a later call starts a new one', async () => {
        const fetchMock = vi.fn(() => Promise.resolve(new Response(BODY)));
        const refresh = reuseInFlight(() => fetchShopPayload({ url: URL, fetch: fetchMock, timeoutMs: 1000, lastValidator: undefined, lastPayload: undefined }));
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
