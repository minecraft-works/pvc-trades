import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { PlayersDataSchema } from '../../src/map/player-schema.js';
import { named, readStream, stubUpstream, VALID_PLAYER as VALID } from '../../tests/helpers/player-stream.js';
import worker from './index.js';
import { STREAM_TICK_MS } from './stream.js';
import { resetCache } from './upstream.js';

const env = { PLAYERS_UPSTREAM_URL: 'https://upstream.test/maps/tiles/players.json' };

const STREAM_URL = 'https://pvc-players.test/stream';

function get(method = 'GET'): Request {
    return new Request('https://pvc-players.test/', { method });
}

async function readPlayers(response: Response) {
    const parsed = v.safeParse(PlayersDataSchema, await response.json());
    expect(parsed.success).toBe(true);
    return parsed.success ? parsed.output.players : [];
}

/**
 * A response's headers
 * @param response - Response
 * @returns Its headers by lowercase name
 */
function headersOf(response: Response): Record<string, string> {
    return Object.fromEntries(response.headers);
}

describe('players worker', () => {
    beforeEach(() => {
        resetCache();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test('reshapes valid players for the app, readable from any origin, and lets the edge keep the list for a second', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: [VALID, { ...VALID, uuid: 'u-2', world: 'World_nether' }] }))));

        const response = await worker.fetch(get(), env);
        const head = await worker.fetch(get('HEAD'), env);
        const players = await readPlayers(response);

        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=1');
        expect(head.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=1');
        expect(players.map(player => player.foreign)).toEqual([false, true]);
    });

    test('answers HEAD with headers and no body', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: [VALID] }))));

        const response = await worker.fetch(get('HEAD'), env);

        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toContain('application/json');
        expect(await response.text()).toBe('');
    });

    test.each(['POST', 'PUT', 'DELETE', 'PATCH'])('rejects %s with 405 and the allowed methods', async (method) => {
        const upstream = vi.fn(() => Promise.resolve(Response.json({ players: [] })));
        vi.stubGlobal('fetch', upstream);

        const response = await worker.fetch(new Request('https://pvc-players.test/', { method, body: '{}' }), env);

        expect(response.status).toBe(405);
        expect(response.headers.get('Allow')).toBe('GET, HEAD, OPTIONS');
        expect(upstream).not.toHaveBeenCalled();
    });

    test('reports upstream failures as 502 that no cache keeps', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('down', { status: 503 }))));

        const response = await worker.fetch(get(), env);

        expect(response.status).toBe(502);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
    });

    test('pins every header of each kind of answer', async () => {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS', 'access-control-allow-headers': 'Last-Event-ID' };
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: [VALID] }))));
        const list = { ...cors, 'content-type': 'application/json', 'cache-control': 'public, max-age=0, s-maxage=1' };

        expect(headersOf(await worker.fetch(get(), env))).toEqual(list);
        expect(headersOf(await worker.fetch(get('HEAD'), env))).toEqual(list);
        expect(headersOf(await worker.fetch(get('OPTIONS'), env))).toEqual({ ...cors, 'cache-control': 'no-store' });
        expect(headersOf(await worker.fetch(get('DELETE'), env))).toEqual({ ...cors, 'cache-control': 'no-store', 'allow': 'GET, HEAD, OPTIONS' });
        expect(headersOf(await worker.fetch(new Request(STREAM_URL, { method: 'HEAD' }), env)))
            .toEqual({ ...cors, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform' });
        resetCache();
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('down', { status: 503 }))));
        const failure = await worker.fetch(get(), env);
        expect(headersOf(failure)).toEqual({ ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' });
        expect(await failure.json()).toEqual({ error: 'Upstream returned 503' });
        resetCache();
        const headFailure = await worker.fetch(get('HEAD'), env);
        expect(headFailure.status).toBe(502);
        expect(headersOf(headFailure)).toEqual(headersOf(failure));
        expect(await headFailure.text()).toBe('');
    });
});

function openStream(headers: Record<string, string> = {}): Promise<Response> {
    return worker.fetch(new Request(STREAM_URL, { headers }), env);
}

/** Fresh cache, fake timers and no stubs around each stream test */
function useStreamSetup(): void {
    beforeEach(() => {
        resetCache();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
}

/**
 * Execution context stand-in that counts what is kept alive
 * @returns Context and the number of waitUntil calls
 */
function createContext(): { context: { waitUntil: (promise: Promise<unknown>) => void }; kept: () => number } {
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();
    return { context: { waitUntil }, kept: () => waitUntil.mock.calls.length };
}

describe('players worker streams', () => {
    useStreamSetup();

    test('concurrent streams and JSON requests share one upstream request per tick', async () => {
        const upstream = stubUpstream([VALID]);
        const streams = await Promise.all([openStream(), openStream(), openStream()]);
        const readings = streams.map(response => readStream(response));
        await readPlayers(await worker.fetch(get(), env));

        await vi.advanceTimersByTimeAsync(4 * STREAM_TICK_MS);

        expect(upstream).toHaveBeenCalledTimes(5);
        for (const reading of readings) {
            expect(named(reading.events(), 'players')).toHaveLength(1);
            await reading.reader.cancel();
        }
    });

    test('allows the Last-Event-ID header across origins', async () => {
        const response = await worker.fetch(new Request(STREAM_URL, { method: 'OPTIONS' }), env);

        expect(response.status).toBe(204);
        expect(response.headers.get('Access-Control-Allow-Headers')).toBe('Last-Event-ID');
    });

    test('keeps the upstream request and the stream alive with waitUntil', async () => {
        stubUpstream([VALID]);
        const json = createContext();
        await worker.fetch(get(), env, json.context);
        expect(json.kept()).toBe(1);

        resetCache();
        const stream = createContext();
        const reading = readStream(await worker.fetch(new Request(STREAM_URL), env, stream.context));
        await vi.advanceTimersByTimeAsync(0);
        // The stream's pump, and the upstream request it started
        expect(stream.kept()).toBe(2);
        await reading.reader.cancel();
    });
});
