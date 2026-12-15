import * as v from 'valibot';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { PlayersDataSchema } from '../../src/map/player-schema.js';
import { named, readStream, stubUpstream, VALID_PLAYER as VALID } from '../../tests/helpers/player-stream.js';
import { STREAM_MAX_FAILURES, STREAM_MAX_MS, STREAM_PING_MS, STREAM_TICK_MS, streamPlayers } from './stream.js';
import { resetCache } from './upstream.js';

const STREAM_URL = 'https://pvc-players.test/stream';
const OPTIONS = { url: 'https://upstream.test/maps/tiles/players.json', cors: { 'Access-Control-Allow-Origin': '*' }, context: undefined };

function openStream(headers: Record<string, string> = {}): Promise<Response> {
    return Promise.resolve(streamPlayers(new Request(STREAM_URL, { headers }), OPTIONS));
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

describe('stream events', () => {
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

describe('stream lifetime', () => {
    useStreamSetup();

    test('keeps its work alive with waitUntil until it ends', async () => {
        stubUpstream([VALID]);
        const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();

        const stream = readStream(streamPlayers(new Request(STREAM_URL), { ...OPTIONS, context: { waitUntil } }));
        await vi.advanceTimersByTimeAsync(0);

        // The stream's pump, and the upstream request it started
        expect(waitUntil).toHaveBeenCalledTimes(2);
        await stream.reader.cancel();
    });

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

        const stream = readStream(streamPlayers(new Request(STREAM_URL, { signal: controller.signal }), OPTIONS));
        await vi.advanceTimersByTimeAsync(0);

        expect(stream.ended()).toBe(true);
        expect(upstream).not.toHaveBeenCalled();
    });

    test('answers HEAD on the stream with its headers and no body', async () => {
        const upstream = stubUpstream([VALID]);

        const response = streamPlayers(new Request(STREAM_URL, { method: 'HEAD' }), OPTIONS);

        expect(Object.fromEntries(response.headers)).toEqual({
            'access-control-allow-origin': '*', 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform',
        });
        expect(await response.text()).toBe('');
        expect(upstream).not.toHaveBeenCalled();
    });
});
