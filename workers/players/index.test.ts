import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { PlayersDataSchema } from '../../src/map/player-schema.js';
import worker from './index.js';
import { STREAM_MAX_FAILURES, STREAM_MAX_MS, STREAM_PING_MS, STREAM_TICK_MS } from './stream.js';
import { resetCache, UPSTREAM_TIMEOUT_MS } from './upstream.js';

const env = { PLAYERS_UPSTREAM_URL: 'https://upstream.test/maps/tiles/players.json' };

const STREAM_URL = 'https://pvc-players.test/stream';

const VALID = { uuid: 'u-1', name: 'Steve', world: 'world', x: 10, y: 64, z: -20, yaw: 90 };

function get(method = 'GET'): Request {
    return new Request('https://pvc-players.test/', { method });
}

async function readPlayers(response: Response) {
    const parsed = v.safeParse(PlayersDataSchema, await response.json());
    expect(parsed.success).toBe(true);
    return parsed.success ? parsed.output.players : [];
}

async function playersFor(upstreamPlayers: unknown[]): Promise<{ name: string }[]> {
    resetCache();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: upstreamPlayers }))));
    return readPlayers(await worker.fetch(get(), env));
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

    test('reshapes valid players for the app', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: [VALID, { ...VALID, uuid: 'u-2', world: 'World_nether' }] }))));

        const response = await worker.fetch(get(), env);
        const players = await readPlayers(response);

        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(players[0]).toMatchObject({ uuid: 'u-1', foreign: false, position: { x: 10, y: 64, z: -20 }, rotation: { yaw: 90 } });
        expect(players[1]).toMatchObject({ foreign: true });
    });

    test('lets the edge keep the list for a second and asks Cloudflare to share the upstream answer', async () => {
        const upstream = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ players: [VALID] })));
        vi.stubGlobal('fetch', upstream);

        const response = await worker.fetch(get(), env);
        const head = await worker.fetch(get('HEAD'), env);

        expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=1');
        expect(head.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=1');
        expect(upstream).toHaveBeenCalledWith(env.PLAYERS_UPSTREAM_URL, expect.objectContaining({
            cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 1, '300-599': -1 } },
        }));
    });

    test('drops players with an oversized or empty name or UUID', async () => {
        const players = await playersFor([
            { ...VALID, name: 'a'.repeat(64) },
            { ...VALID, name: 'a'.repeat(65) },
            { ...VALID, name: '' },
            { ...VALID, uuid: 'u'.repeat(65) },
        ]);

        expect(players.map(player => player.name)).toEqual(['a'.repeat(64)]);
    });

    test('drops players with non-finite or out-of-range coordinates', async () => {
        const players = await playersFor([
            { ...VALID, name: 'edge', x: 30_000_000, z: -30_000_000 },
            { ...VALID, name: 'far-x', x: 30_000_001 },
            { ...VALID, name: 'far-y', y: -1e9 },
            { ...VALID, name: 'nan', z: Number.NaN },
            { ...VALID, name: 'bad-yaw', yaw: Number.POSITIVE_INFINITY },
            { ...VALID, name: 'string', x: '10' },
        ]);

        expect(players.map(player => player.name)).toEqual(['edge']);
    });

    test('drops players in unknown worlds and keeps the usual spellings', async () => {
        const worlds = ['world', 'world_nether', 'minecraft:the_end', 'minecraft_overworld', 'The_Nether', 'creative', '', 'world_nether<script>'];
        const players = await playersFor(worlds.map((world, index) => ({ ...VALID, name: `p${String(index)}`, world })));

        expect(players.map(player => player.name)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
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

/** One Server-Sent Event as the stream wrote it */
interface StreamEvent {
    retry?: string;
    id?: string;
    event?: string;
    data?: string;
}

/** Events read from a stream so far, and whether it has ended */
interface StreamReading {
    readonly events: () => StreamEvent[];
    readonly ended: () => boolean;
    readonly reader: ReadableStreamDefaultReader<Uint8Array>;
}

function parseEvent(block: string): StreamEvent {
    return Object.fromEntries(block.split('\n').map(line => {
        const colon = line.indexOf(': ');
        return [line.slice(0, colon), line.slice(colon + 2)];
    }));
}

/**
 * Read a stream's events in the background, as a browser would
 * @param response - Stream response
 * @returns The events, filled as they arrive
 */
function readStream(response: Response): StreamReading {
    const reader = (response.body ?? new ReadableStream<Uint8Array>()).getReader();
    const decoder = new TextDecoder();
    let events: StreamEvent[] = [];
    let buffer = '';
    let ended = false;
    void (async () => {
        for (;;) {
            const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
            if (done) { ended = true; return; }
            const blocks = (buffer + decoder.decode(value)).split('\n\n');
            buffer = blocks.at(-1) ?? '';
            events = [...events, ...blocks.slice(0, -1).map(block => parseEvent(block))];
        }
    })();
    return { reader, events: () => events, ended: () => ended };
}

function openStream(headers: Record<string, string> = {}): Promise<Response> {
    return worker.fetch(new Request(STREAM_URL, { headers }), env);
}

/**
 * Upstream answering with the given player lists in turn (the last one repeats)
 * @param lists - Player lists
 * @returns The stubbed fetch
 */
function stubUpstream(...lists: unknown[][]) {
    let call = 0;
    const upstream = vi.fn(() => {
        const players = lists[Math.min(call++, lists.length - 1)];
        return Promise.resolve(Response.json({ players }));
    });
    vi.stubGlobal('fetch', upstream);
    return upstream;
}

const named = (events: StreamEvent[], name: string) => events.filter(event => event.event === name);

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

describe('players worker stream events', () => {
    useStreamSetup();

    test('starts with a retry hint and the current snapshot', async () => {
        stubUpstream([VALID]);

        const response = await openStream();
        const stream = readStream(response);
        await vi.advanceTimersByTimeAsync(0);

        expect(response.headers.get('Content-Type')).toBe('text/event-stream; charset=utf-8');
        expect(response.headers.get('Cache-Control')).toBe('no-store, no-transform');
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(stream.events()[0]).toEqual({ retry: '1000' });
        const [players] = named(stream.events(), 'players');
        expect(players?.id).toBe(String(Date.now()));
        const data: unknown = JSON.parse(players?.data ?? '');
        expect(data).toMatchObject({ players: [{ name: 'Steve', position: { x: 10 } }], t: Date.now() });
        expect(v.safeParse(PlayersDataSchema, data).success).toBe(true);
        await stream.reader.cancel();
    });

    test('skips the snapshot the client already has (Last-Event-ID) and pings instead', async () => {
        stubUpstream([VALID]);
        const first = readStream(await openStream());
        await vi.advanceTimersByTimeAsync(0);
        const id = named(first.events(), 'players')[0]?.id ?? '';

        // Players unchanged a few seconds later: the id stays the same
        await vi.advanceTimersByTimeAsync(3 * STREAM_TICK_MS);
        const second = readStream(await openStream({ 'Last-Event-ID': id }));
        await vi.advanceTimersByTimeAsync(0);

        expect(named(second.events(), 'players')).toHaveLength(0);
        expect(named(second.events(), 'ping')).toHaveLength(1);
        await first.reader.cancel();
        await second.reader.cancel();
    });

    test('sends a snapshot only when the players change', async () => {
        const moved = { ...VALID, x: 11 };
        stubUpstream([VALID], [VALID], [moved], [moved], [VALID]);
        const stream = readStream(await openStream());

        await vi.advanceTimersByTimeAsync(5 * STREAM_TICK_MS);

        const xs = named(stream.events(), 'players').map((event) => {
            const parsed = v.safeParse(PlayersDataSchema, JSON.parse(event.data ?? ''));
            return parsed.success ? parsed.output.players[0]?.position.x : undefined;
        });
        expect(xs).toEqual([10, 11, 10]);
        expect(new Set(named(stream.events(), 'players').map(event => event.id)).size).toBe(3);
        await stream.reader.cancel();
    });

    test('pings while nothing changes', async () => {
        stubUpstream([VALID]);
        const stream = readStream(await openStream());

        await vi.advanceTimersByTimeAsync(STREAM_PING_MS * 2 + STREAM_TICK_MS);

        const pings = named(stream.events(), 'ping');
        expect(pings).toHaveLength(2);
        expect(Number(pings[0]?.data)).toBeGreaterThan(0);
        await stream.reader.cancel();
    });
});

describe('players worker stream lifetime', () => {
    useStreamSetup();

    test('ends after STREAM_MAX_MS with one upstream request per tick at most', async () => {
        const upstream = stubUpstream([VALID]);
        const stream = readStream(await openStream());

        await vi.advanceTimersByTimeAsync(STREAM_MAX_MS - STREAM_TICK_MS);
        expect(stream.ended()).toBe(false);
        await vi.advanceTimersByTimeAsync(STREAM_TICK_MS);

        expect(stream.ended()).toBe(true);
        expect(upstream).toHaveBeenCalledTimes(STREAM_MAX_MS / STREAM_TICK_MS);
    });

    test('ends after repeated upstream failures', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('down', { status: 503 }))));
        const stream = readStream(await openStream());

        await vi.advanceTimersByTimeAsync(STREAM_MAX_FAILURES * STREAM_TICK_MS);

        expect(stream.ended()).toBe(true);
        expect(named(stream.events(), 'players')).toHaveLength(0);
    });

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

    test('stops checking upstream when the client goes away', async () => {
        const upstream = stubUpstream([VALID]);
        const stream = readStream(await openStream());
        await vi.advanceTimersByTimeAsync(STREAM_TICK_MS);
        const calls = upstream.mock.calls.length;

        await stream.reader.cancel();
        await vi.advanceTimersByTimeAsync(5 * STREAM_TICK_MS);

        expect(upstream.mock.calls.length).toBeLessThanOrEqual(calls + 1);
    });

    test('ends without asking upstream once the client disconnected (request signal)', async () => {
        const upstream = stubUpstream([VALID]);
        const controller = new AbortController();
        controller.abort();

        const stream = readStream(await worker.fetch(new Request(STREAM_URL, { signal: controller.signal }), env));
        await vi.advanceTimersByTimeAsync(0);

        expect(stream.ended()).toBe(true);
        expect(upstream).not.toHaveBeenCalled();
    });

    test('answers HEAD on the stream with its headers and no body', async () => {
        const upstream = stubUpstream([VALID]);

        const response = await worker.fetch(new Request(STREAM_URL, { method: 'HEAD' }), env);

        expect(response.headers.get('Content-Type')).toContain('text/event-stream');
        expect(await response.text()).toBe('');
        expect(upstream).not.toHaveBeenCalled();
    });

    test('allows the Last-Event-ID header across origins', async () => {
        const response = await worker.fetch(new Request(STREAM_URL, { method: 'OPTIONS' }), env);

        expect(response.status).toBe(204);
        expect(response.headers.get('Access-Control-Allow-Headers')).toBe('Last-Event-ID');
    });
});

/**
 * Upstream that never answers, not even when its request is aborted
 * @returns The stubbed fetch
 */
function stubHangingUpstream() {
    const upstream = vi.fn(() => new Promise<Response>(() => { /* never settles */ }));
    vi.stubGlobal('fetch', upstream);
    return upstream;
}

/**
 * Execution context stand-in that counts what is kept alive
 * @returns Context and the number of waitUntil calls
 */
function createContext(): { context: { waitUntil: (promise: Promise<unknown>) => void }; kept: () => number } {
    const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();
    return { context: { waitUntil }, kept: () => waitUntil.mock.calls.length };
}

describe('players worker upstream failures', () => {
    useStreamSetup();

    test('a hanging upstream request fails after UPSTREAM_TIMEOUT_MS instead of blocking the JSON route', async () => {
        stubHangingUpstream();

        const pending = worker.fetch(get(), env);
        await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS);

        const response = await pending;
        expect(response.status).toBe(502);
    });

    test('an in-flight request older than the timeout is replaced, even if it never settles', async () => {
        // The request that started it was cancelled with its timers, so nothing settles it
        const upstream = vi.fn()
            .mockImplementationOnce(() => new Promise<Response>(() => { /* never settles */ }))
            .mockImplementation(() => Promise.resolve(Response.json({ players: [VALID] })));
        vi.stubGlobal('fetch', upstream);
        void worker.fetch(get(), env);
        await vi.advanceTimersByTimeAsync(0);

        vi.setSystemTime(Date.now() + UPSTREAM_TIMEOUT_MS + 1);
        const players = await readPlayers(await worker.fetch(get(), env));

        expect(players.map(player => player.name)).toEqual(['Steve']);
        expect(upstream).toHaveBeenCalledTimes(2);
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