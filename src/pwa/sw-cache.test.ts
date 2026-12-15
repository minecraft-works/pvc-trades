import { afterEach, describe, expect, test, vi } from 'vitest';

import { PWA_STORED_AT_HEADER } from '../constants/pwa.js';
import {
    bodyVersion,
    type DataStore,
    isNewer,
    isRefresh,
    respondWithShops,
    type ShopsResponseOptions,
    withStoredAt,
    withTimeout,
} from './sw-cache.js';

const KEY = 'https://example.test/pvc-trades/shop-data';
const NOW = 1_700_000_000_000;

/**
 * A cache with at most the one entry the shop data uses
 * @param initial - Stored copy to start with
 * @returns The store, with its entries to inspect
 */
function memoryStore(initial?: Response): DataStore & { readonly entries: Map<string, Response> } {
    const entries = new Map<string, Response>();
    if (initial) { entries.set(KEY, initial); }
    return {
        entries,
        match: key => Promise.resolve(entries.get(key)?.clone()),
        put: (key, response) => { entries.set(key, response); return Promise.resolve(); },
    };
}

function storedResponse(body: string, etag: string, storedAt = NOW - 60_000): Response {
    return new Response(body, { headers: { ETag: etag, [PWA_STORED_AT_HEADER]: String(storedAt) } });
}

interface Run {
    readonly response: Promise<Response>;
    /** Resolves when the background work (storing) is done */
    readonly settled: () => Promise<unknown>;
}

function run(overrides: Partial<ShopsResponseOptions>): Run {
    const pending: Promise<unknown>[] = [];
    const response = respondWithShops({
        refresh: true,
        fetch: () => Promise.resolve(new Response('fresh', { headers: { ETag: '"v2"' } })),
        store: memoryStore(),
        key: KEY,
        now: () => NOW,
        timeoutMs: 8000,
        waitUntil: promise => { pending.push(promise); },
        ...overrides,
    });
    return { response, settled: async () => { await response; return Promise.all(pending); } };
}

/**
 * A network that answers after a delay (fake timers)
 * @param body - Response body
 * @param ms - Delay
 * @returns Fetch function
 */
function answerAfter(body: string, ms: number): () => Promise<Response> {
    return () => new Promise((resolve) => {
        setTimeout(() => { resolve(new Response(body, { headers: { ETag: `"${body}"` } })); }, ms);
    });
}

function failing(): Promise<Response> {
    return Promise.resolve(new Response('down', { status: 503 }));
}

afterEach(() => {
    vi.useRealTimers();
});

describe('isRefresh', () => {
    test('a plain fetch is a first load; revalidating requests are refreshes', () => {
        expect(isRefresh('default')).toBe(false);
        expect(isRefresh('no-cache')).toBe(true);
        expect(isRefresh('reload')).toBe(true);
    });
});

describe('bodyVersion and isNewer', () => {
    test('the version is the ETag without its weak prefix, else Last-Modified', () => {
        expect(bodyVersion(new Headers({ ETag: 'W/"a"', 'Last-Modified': 'Mon' }))).toBe('"a"');
        expect(bodyVersion(new Headers({ 'Last-Modified': 'Mon' }))).toBe('Mon');
        expect(bodyVersion(new Headers())).toBeUndefined();
    });

    test('a different or unknown version counts as newer', () => {
        expect(isNewer('"a"', '"a"')).toBe(false);
        expect(isNewer('"a"', '"b"')).toBe(true);
        expect(isNewer(undefined, '"b"')).toBe(true);
        expect(isNewer('"a"', undefined)).toBe(true);
    });
});

describe('withStoredAt', () => {
    test('stamps the time, keeps status, body and other headers, and drops Vary', async () => {
        const original = new Response('body', { status: 200, headers: { ETag: '"a"', Vary: 'Origin' } });
        const stored = withStoredAt(original, NOW);
        expect(stored.headers.get(PWA_STORED_AT_HEADER)).toBe(String(NOW));
        expect(stored.headers.get('etag')).toBe('"a"');
        expect(stored.headers.get('vary')).toBeNull();
        expect(stored.status).toBe(200);
        expect(await stored.text()).toBe('body');
    });
});

describe('withTimeout', () => {
    test('passes the result on in time and rejects after the limit', async () => {
        await expect(withTimeout(Promise.resolve('ok'), 100)).resolves.toBe('ok');
        vi.useFakeTimers();
        const late = withTimeout(new Promise(() => { /* never settles */ }), 100);
        vi.advanceTimersByTime(100);
        await expect(late).rejects.toThrow('No response within 100 ms');
    });
});

describe('respondWithShops on a first load', () => {
    test('answers with the stored copy at once, without the network', async () => {
        const fetch = vi.fn(() => Promise.resolve(new Response('fresh')));
        const response = await run({ fetch, refresh: false, store: memoryStore(storedResponse('stored', '"v1"')) }).response;
        expect(await response.text()).toBe('stored');
        expect(response.headers.get(PWA_STORED_AT_HEADER)).not.toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });

    test('without a stored copy fetches and stores the data with the time', async () => {
        const store = memoryStore();
        const { response, settled } = run({ refresh: false, store });
        const answer = await response;
        expect(await answer.text()).toBe('fresh');
        await settled();
        const stored = store.entries.get(KEY);
        expect(await stored?.text()).toBe('fresh');
        expect(stored?.headers.get(PWA_STORED_AT_HEADER)).toBe(String(NOW));
    });
});

describe('respondWithShops on a refresh', () => {
    test('prefers the network and stores a new version', async () => {
        const store = memoryStore(storedResponse('stored', '"v1"'));
        const { response, settled } = run({ store });
        const answer = await response;
        expect(await answer.text()).toBe('fresh');
        expect(answer.headers.get(PWA_STORED_AT_HEADER)).toBeNull();
        await settled();
        expect(await store.entries.get(KEY)?.text()).toBe('fresh');
    });

    test('keeps the stored copy (and its time) when the version is the same', async () => {
        const store = memoryStore(storedResponse('stored', '"v2"', NOW - 5000));
        const { settled } = run({ store });
        await settled();
        expect(store.entries.get(KEY)?.headers.get(PWA_STORED_AT_HEADER)).toBe(String(NOW - 5000));
    });

    test('falls back to the stored copy when the network fails', async () => {
        const store = memoryStore(storedResponse('stored', '"v1"'));
        const response = await run({ store, fetch: () => Promise.reject(new TypeError('Failed to fetch')) }).response;
        expect(await response.text()).toBe('stored');
        expect(response.headers.get(PWA_STORED_AT_HEADER)).not.toBeNull();
    });

    test('falls back to the stored copy when the network is too slow', async () => {
        vi.useFakeTimers();
        const store = memoryStore(storedResponse('stored', '"v1"'));
        const { response } = run({ store, timeoutMs: 8000, fetch: () => new Promise(() => { /* hangs */ }) });
        await vi.advanceTimersByTimeAsync(8000);
        const answer = await response;
        expect(await answer.text()).toBe('stored');
    });

    test('stores an answer that comes after the timeout, for the next time', async () => {
        vi.useFakeTimers();
        const store = memoryStore(storedResponse('stored', '"v1"'));
        const { response, settled } = run({ store, timeoutMs: 8000, fetch: answerAfter('late', 10_000) });
        await vi.advanceTimersByTimeAsync(8000);
        const answer = await response;
        expect(await answer.text()).toBe('stored');
        await vi.advanceTimersByTimeAsync(2000);
        await settled();
        expect(await store.entries.get(KEY)?.text()).toBe('late');
    });

    test('timeout with no copy: waits for the slow network, answers and stores it', async () => {
        vi.useFakeTimers();
        const store = memoryStore();
        const slow = answerAfter('slow', 20_000);
        for (const refresh of [false, true]) {
            store.entries.clear();
            const { response, settled } = run({ refresh, store, timeoutMs: 8000, fetch: slow });
            await vi.advanceTimersByTimeAsync(20_000);
            const answer = await response;
            expect(answer.type).not.toBe('error');
            expect(await answer.text()).toBe('slow');
            await settled();
            expect(await store.entries.get(KEY)?.text()).toBe('slow');
        }
    });

    test('falls back to the stored copy on a server error, and passes the error on without one', async () => {
        const withCopy = await run({ store: memoryStore(storedResponse('stored', '"v1"')), fetch: failing }).response;
        expect(await withCopy.text()).toBe('stored');
        const withoutCopy = await run({ fetch: failing }).response;
        expect(withoutCopy.status).toBe(503);
    });

    test('without network or stored copy answers with a network error', async () => {
        const response = await run({ fetch: () => Promise.reject(new TypeError('Failed to fetch')) }).response;
        expect(response.type).toBe('error');
    });

    test('does not store error answers', async () => {
        const store = memoryStore();
        const { settled } = run({ store, fetch: () => Promise.resolve(new Response('missing', { status: 404 })) });
        await settled();
        expect(store.entries.size).toBe(0);
    });

    test('a failure to store (quota) still answers with the fresh data', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* expected */ });
        const store: DataStore = { match: () => Promise.resolve(undefined), put: () => Promise.reject(new DOMException('Quota', 'QuotaExceededError')) };
        const { response, settled } = run({ store });
        const answer = await response;
        expect(await answer.text()).toBe('fresh');
        await expect(settled()).resolves.toBeDefined();
    });
});
