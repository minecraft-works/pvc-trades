import { describe, expect, test, vi } from 'vitest';

import { PWA_STORED_AT_HEADER } from '../constants/pwa.js';
import { fetchInitialShopData, type InitialShopFetchOptions } from './shop-fetch.js';

const URL = 'https://shops.example/data.json';
const BODY = '{"data":[]}';
const STORED = { [PWA_STORED_AT_HEADER]: String(Date.now() - 60_000) };

/**
 * Processing that accepts only BODY, and rejects anything else like a body that is not JSON
 * @param payload - Body
 * @returns Processed data
 */
function processOnlyBody(payload: string): Promise<string | undefined> {
    return payload === BODY ? Promise.resolve('processed') : Promise.reject(new SyntaxError('Not JSON'));
}

/**
 * Options whose fetch answers with the given responses in turn
 * @param responses - Answer of each request
 * @param cache - Cache mode of the first request
 * @returns Options and the fetch mock
 */
function initialOptions(responses: readonly Response[], cache: RequestCache = 'default'): { options: InitialShopFetchOptions<string>; fetchMock: ReturnType<typeof vi.fn<typeof fetch>> } {
    let next = 0;
    const fetchMock = vi.fn<typeof fetch>(() => {
        const response = responses[next++];
        return response ? Promise.resolve(response) : Promise.reject(new Error('no more responses'));
    });
    return { options: { cache, url: URL, fetch: fetchMock, process: processOnlyBody }, fetchMock };
}

describe('fetchInitialShopData', () => {

    test('processes the first answer, asking with the given cache mode', async () => {
        const { options: initial, fetchMock } = initialOptions([new Response(BODY, { headers: { ETag: '"v1"' } })]);
        await expect(fetchInitialShopData(initial)).resolves.toEqual({ payload: BODY, validator: 'etag:"v1"', storedAt: undefined, data: 'processed' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0]?.[1]?.cache).toBe('default');
    });

    test("asks the network when the service worker's stored copy can't be processed", async () => {
        const { options: initial, fetchMock } = initialOptions([new Response('broken', { headers: STORED }), new Response(BODY)]);
        await expect(fetchInitialShopData(initial)).resolves.toMatchObject({ payload: BODY, storedAt: undefined, data: 'processed' });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock.mock.calls[1]?.[1]?.cache).toBe('no-cache');
    });

    test('fresh data that cannot be processed, or an HTTP error, is not asked for again', async () => {
        const broken = initialOptions([new Response('broken'), new Response(BODY)]);
        await expect(fetchInitialShopData(broken.options)).resolves.toBeUndefined();
        expect(broken.fetchMock).toHaveBeenCalledTimes(1);

        const failed = initialOptions([new Response(BODY, { status: 502 }), new Response(BODY)]);
        await expect(fetchInitialShopData(failed.options)).resolves.toBeUndefined();
        expect(failed.fetchMock).toHaveBeenCalledTimes(1);
    });

    test('a broken stored copy from a no-cache request (the network failed) is not asked for again', async () => {
        const { options: initial, fetchMock } = initialOptions([new Response('broken', { headers: STORED }), new Response(BODY)], 'no-cache');
        await expect(fetchInitialShopData(initial)).resolves.toBeUndefined();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
