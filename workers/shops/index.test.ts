import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import worker, { resetCache } from './index.js';

const env = { SHOPS_UPSTREAM_URL: 'https://upstream.test/shops/data.json' };
const BODY = '{"information":{},"data":[]}';
const ETAG = '"abc-123"';
const LAST_MODIFIED = 'Fri, 27 Nov 2026 17:41:05 GMT';

function request(headers: Record<string, string> = {}): Request {
    return new Request('https://pvc-shops.test/', { headers });
}

/**
 * A response's headers
 * @param response - Response
 * @returns Its headers by lowercase name
 */
function headersOf(response: Response): Record<string, string> {
    return Object.fromEntries(response.headers);
}

describe('shops worker', () => {
    const upstream = vi.fn<typeof fetch>();

    beforeEach(() => {
        resetCache();
        upstream.mockReset();
        upstream.mockImplementation(() => Promise.resolve(new Response(BODY, {
            status: 200,
            headers: { ETag: ETAG, 'Last-Modified': LAST_MODIFIED },
        })));
        vi.stubGlobal('fetch', upstream);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    test('forwards the body with the upstream validators; browsers revalidate, the edge keeps it briefly', async () => {
        const response = await worker.fetch(request(), env);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(BODY);
        expect(response.headers.get('ETag')).toBe(ETAG);
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=15');
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    });

    test('lets the edge keep a copy only for the rest of the isolate copy\'s 15 s', async () => {
        vi.useFakeTimers();
        await worker.fetch(request(), env);
        vi.advanceTimersByTime(10_500);
        const reused = await worker.fetch(request({ 'If-None-Match': ETAG }), env);
        vi.advanceTimersByTime(5000);
        const refetched = await worker.fetch(request(), env);

        expect(reused.status).toBe(304);
        expect(reused.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=5');
        expect(refetched.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=15');
        expect(upstream).toHaveBeenCalledTimes(2);
    });

    test('answers 304 without a body when the client copy is current', async () => {
        const response = await worker.fetch(request({ 'If-None-Match': ETAG }), env);

        expect(response.status).toBe(304);
        expect(await response.text()).toBe('');
    });

    test('compares entity tags weakly, as Cloudflare weakens them when compressing', async () => {
        upstream.mockImplementation(() => Promise.resolve(new Response(BODY, { status: 200, headers: { ETag: `W/${ETAG}` } })));

        const strong = await worker.fetch(request({ 'If-None-Match': ETAG }), env);
        const weak = await worker.fetch(request({ 'If-None-Match': `W/${ETAG}` }), env);

        expect(strong.status).toBe(304);
        expect(weak.status).toBe(304);
    });

    test('answers the edge\'s revalidation with a 304 that carries the validators and a new edge lifetime', async () => {
        vi.useFakeTimers();
        await worker.fetch(request(), env);
        vi.advanceTimersByTime(15_000);

        const revalidated = await worker.fetch(request({ 'If-None-Match': ETAG }), env);

        expect(revalidated.status).toBe(304);
        expect(revalidated.headers.get('ETag')).toBe(ETAG);
        expect(revalidated.headers.get('Last-Modified')).toBe(LAST_MODIFIED);
        expect(revalidated.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=15');
    });

    test('answers If-Modified-Since with 304 only for the current Last-Modified', async () => {
        const current = await worker.fetch(request({ 'If-Modified-Since': LAST_MODIFIED }), env);
        const older = await worker.fetch(request({ 'If-Modified-Since': 'Thu, 26 Nov 2026 10:00:00 GMT' }), env);

        expect(current.status).toBe(304);
        expect(older.status).toBe(200);
    });

    test('lets If-None-Match decide when a request carries both validators', async () => {
        const response = await worker.fetch(request({ 'If-None-Match': '"old"', 'If-Modified-Since': LAST_MODIFIED }), env);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(BODY);
    });

    test('sends the full body when the client copy is outdated', async () => {
        const response = await worker.fetch(request({ 'If-None-Match': '"old"' }), env);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(BODY);
    });

    test('reuses the upstream response for quick repeat requests', async () => {
        await worker.fetch(request(), env);
        await worker.fetch(request(), env);

        expect(upstream).toHaveBeenCalledTimes(1);
    });

    test('never makes a request wait on the upstream fetch of another request, which may have ended', async () => {
        upstream.mockImplementationOnce(() => new Promise<Response>(() => { /* its request was cancelled */ }));
        void worker.fetch(request(), env);

        const response = await worker.fetch(request(), env);

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(BODY);
    });

    test('reports upstream failures as 502 that no cache keeps', async () => {
        upstream.mockImplementation(() => Promise.resolve(new Response('down', { status: 503 })));

        const response = await worker.fetch(request(), env);

        expect(response.status).toBe(502);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
    });

    test('answers HEAD with the GET headers and no body', async () => {
        const response = await worker.fetch(new Request('https://pvc-shops.test/', { method: 'HEAD' }), env);

        expect(response.status).toBe(200);
        expect(response.headers.get('ETag')).toBe(ETAG);
        expect(await response.text()).toBe('');
    });

    test.each(['POST', 'PUT', 'DELETE', 'PATCH'])('rejects %s with 405 and the allowed methods', async (method) => {
        const response = await worker.fetch(new Request('https://pvc-shops.test/', { method, body: '{}' }), env);

        expect(response.status).toBe(405);
        expect(response.headers.get('Allow')).toBe('GET, HEAD, OPTIONS');
        expect(upstream).not.toHaveBeenCalled();
    });

    test('pins every header of each kind of answer', async () => {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS', 'access-control-expose-headers': 'ETag, Last-Modified' };
        const answer = { ...cors, 'content-type': 'application/json', 'cache-control': 'public, max-age=0, s-maxage=15', 'etag': ETAG, 'last-modified': LAST_MODIFIED };

        vi.useFakeTimers();
        expect(headersOf(await worker.fetch(request(), env))).toEqual(answer);
        expect(headersOf(await worker.fetch(request({ 'If-None-Match': ETAG }), env))).toEqual(answer);
        expect(headersOf(await worker.fetch(new Request('https://pvc-shops.test/', { method: 'HEAD' }), env))).toEqual(answer);
        expect(headersOf(await worker.fetch(new Request('https://pvc-shops.test/', { method: 'OPTIONS' }), env))).toEqual(cors);
        expect(headersOf(await worker.fetch(new Request('https://pvc-shops.test/', { method: 'POST' }), env))).toEqual({ ...cors, allow: 'GET, HEAD, OPTIONS' });
        resetCache();
        upstream.mockImplementation(() => Promise.resolve(new Response('down', { status: 503 })));
        const failure = await worker.fetch(request(), env);
        expect(headersOf(failure)).toEqual({ ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' });
        expect(await failure.json()).toEqual({ error: 'Upstream returned 503' });
    });
});

const MergedSchema = v.object({
    information: v.unknown(),
    data: v.array(v.looseObject({ shopName: v.optional(v.string()), shopOwner: v.string() })),
});

const MAPPER_URL = 'https://mapper.test/api/v2/fetch/all';

function urlOf(input: Parameters<typeof fetch>[0]): string {
    if (typeof input === 'string') { return input; }
    return input instanceof URL ? input.href : input.url;
}

function isMapperCall(input: Parameters<typeof fetch>[0]): boolean {
    return urlOf(input).startsWith(MAPPER_URL);
}

async function merged(response: Response): Promise<v.InferOutput<typeof MergedSchema>> {
    return v.parse(MergedSchema, await response.json());
}

describe('shops worker with admin shops', () => {
    const adminEnv = { ...env, ADMIN_SHOPS_URL: MAPPER_URL };
    const UPSTREAM = JSON.stringify({ information: { timeDumped: 'now' }, data: [{ shopOwner: 'Steve', recipes: [] }] });
    const mapperShop = { shopName: 'Bimbus', shopOwner: '##ADMIN##', location: '1, 2, 3', world: 'World', recipes: [] };
    const mapper = { shops: { data: [mapperShop, { shopOwner: 'Alex', recipes: [] }] }, places: [] };

    const upstream = vi.fn<typeof fetch>();
    let mapperResponse: () => Response;

    beforeEach(() => {
        resetCache();
        vi.useFakeTimers();
        mapperResponse = () => Response.json(mapper);
        upstream.mockReset();
        upstream.mockImplementation(input => Promise.resolve(isMapperCall(input)
            ? mapperResponse()
            : new Response(UPSTREAM, { status: 200, headers: { ETag: ETAG } })));
        vi.stubGlobal('fetch', upstream);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    async function shops(headers: Record<string, string> = {}): Promise<Response> {
        return worker.fetch(request(headers), adminEnv);
    }

    test('appends only the mapper admin shops, owned by "Server Admins"', async () => {
        const response = await shops();
        const body = await merged(response);

        expect(body.information).toEqual({ timeDumped: 'now' });
        expect(body.data.map(shop => shop.shopOwner)).toEqual(['Steve', 'Server Admins']);
        expect(body.data[1]?.shopName).toBe('Bimbus');
    });

    test('serves a content ETag that supports 304 and differs from the upstream one', async () => {
        const first = await shops();
        const etag = first.headers.get('ETag');

        const revalidated = await shops({ 'If-None-Match': etag ?? '' });

        expect(etag).not.toBe(ETAG);
        expect(revalidated.status).toBe(304);
    });

    test('keeps serving the last admin shops when the mapper fails later', async () => {
        await shops();
        mapperResponse = () => new Response('down', { status: 503 });
        vi.advanceTimersByTime(604_800_001);

        const response = await shops();
        const body = await merged(response);

        expect(body.data.map(shop => shop.shopOwner)).toEqual(['Steve', 'Server Admins']);
    });

    test('serves the player shops unchanged when the mapper is down', async () => {
        mapperResponse = () => new Response('down', { status: 503 });

        const response = await shops();

        expect(await response.text()).toBe(UPSTREAM);
        expect(response.headers.get('ETag')).toBe(ETAG);
    });

    test('ignores mapper data of an unexpected shape', async () => {
        mapperResponse = () => Response.json({ shops: { error: 'boom' } });

        const response = await shops();

        expect(await response.text()).toBe(UPSTREAM);
    });

    test('asks the mapper once a week, not on every upstream refresh', async () => {
        await shops();
        vi.advanceTimersByTime(86_400_000);
        await shops();
        vi.advanceTimersByTime(86_400_000);
        await shops();

        expect(upstream.mock.calls.filter(([input]) => isMapperCall(input))).toHaveLength(1);
    });

    test('merges the shops the game mod reported, and serves a new report within a minute', async () => {
        const values = new Map<string, string>();
        const kv = {
            get: (key: string) => Promise.resolve(values.get(key)),
            put: (key: string, value: string) => {
                values.set(key, value);
                return Promise.resolve();
            },
        };
        values.set('reported-admin-shops', reportedShopsJson('Megatron'));

        const first = await worker.fetch(request(), { ...adminEnv, ADMIN_SHOPS_KV: kv });
        values.set('reported-admin-shops', reportedShopsJson('Megatron II'));
        vi.advanceTimersByTime(61_000);
        const second = await worker.fetch(request(), { ...adminEnv, ADMIN_SHOPS_KV: kv });

        const before = await merged(first);
        const after = await merged(second);
        expect(before.data.map(shop => shop.shopName)).toEqual([undefined, 'Bimbus', 'Megatron']);
        expect(after.data.at(-1)).toMatchObject({ shopName: 'Megatron II', shopOwner: 'Server Admins' });
        expect(second.headers.get('ETag')).not.toBe(first.headers.get('ETag'));
    });
});

/**
 * The KV value of one reported shop, reported now
 * @param name - The shopkeeper's name
 * @returns The stored reported shops
 */
function reportedShopsJson(name: string): string {
    return JSON.stringify({ shops: [{
        name, x: 500, y: 64, z: 500, world: 'overworld', at: Date.now(),
        trades: [{ costs: [{ type: 'DIAMOND', name: '', amount: 1 }], result: { type: 'DIRT', name: '', amount: 64 } }],
    }] });
}
