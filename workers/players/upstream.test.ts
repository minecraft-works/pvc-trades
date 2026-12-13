import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getSnapshot, resetCache, UPSTREAM_TIMEOUT_MS } from './upstream.js';

const URL_OF = 'https://upstream.test/maps/tiles/players.json';

const VALID = { uuid: 'u-1', name: 'Steve', world: 'world', x: 10, y: 64, z: -20, yaw: 90 };

/**
 * The names the upstream list comes to
 * @param upstreamPlayers - Players as the map server lists them
 * @returns Names of the players kept
 */
async function namesFor(upstreamPlayers: unknown[]): Promise<string[]> {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: upstreamPlayers }))));
    const { players } = await getSnapshot(URL_OF, undefined);
    return players.map(player => player.name);
}

beforeEach(() => {
    resetCache();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('the upstream player list', () => {
    test('reshapes valid players for the app, serialised once for every stream', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: [VALID, { ...VALID, uuid: 'u-2', world: 'World_nether' }] }))));

        const snapshot = await getSnapshot(URL_OF, undefined);

        expect(snapshot.players[0]).toMatchObject({ uuid: 'u-1', foreign: false, position: { x: 10, y: 64, z: -20 }, rotation: { yaw: 90 } });
        expect(snapshot.players[1]).toMatchObject({ foreign: true });
        expect(snapshot.playersJson).toBe(JSON.stringify(snapshot.players));
        expect(snapshot.data).toBe(`{"players":${snapshot.playersJson},"t":${String(snapshot.fetchedAt)}}`);
    });

    test('asks Cloudflare to share the upstream answer for a second, and reuses it in the isolate meanwhile', async () => {
        vi.useFakeTimers();
        const upstream = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ players: [VALID] })));
        vi.stubGlobal('fetch', upstream);

        const first = await getSnapshot(URL_OF, undefined);
        const again = await getSnapshot(URL_OF, undefined);
        vi.advanceTimersByTime(1000);
        const later = await getSnapshot(URL_OF, undefined);

        expect(again).toBe(first);
        expect(later.id).toBe(first.id);
        expect(upstream).toHaveBeenCalledTimes(2);
        expect(upstream).toHaveBeenCalledWith(URL_OF, expect.objectContaining({
            cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 1, '300-599': -1 } },
        }));
    });

    test('drops players with an oversized or empty name or UUID', async () => {
        expect(await namesFor([
            { ...VALID, name: 'a'.repeat(64) },
            { ...VALID, name: 'a'.repeat(65) },
            { ...VALID, name: '' },
            { ...VALID, uuid: 'u'.repeat(65) },
        ])).toEqual(['a'.repeat(64)]);
    });

    test('drops players with non-finite or out-of-range coordinates', async () => {
        expect(await namesFor([
            { ...VALID, name: 'edge', x: 30_000_000, z: -30_000_000 },
            { ...VALID, name: 'far-x', x: 30_000_001 },
            { ...VALID, name: 'far-y', y: -1e9 },
            { ...VALID, name: 'nan', z: Number.NaN },
            { ...VALID, name: 'bad-yaw', yaw: Number.POSITIVE_INFINITY },
            { ...VALID, name: 'string', x: '10' },
            'not a player',
        ])).toEqual(['edge']);
    });

    test('drops players in unknown worlds and keeps the usual spellings', async () => {
        const worlds = ['world', 'world_nether', 'minecraft:the_end', 'minecraft_overworld', 'The_Nether', 'creative', '', 'world_nether<script>'];

        expect(await namesFor(worlds.map((world, index) => ({ ...VALID, name: `p${String(index)}`, world })))).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    });

    test('fails on an upstream error or an unexpected format', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('down', { status: 503 }))));
        await expect(getSnapshot(URL_OF, undefined)).rejects.toThrow('Upstream returned 503');

        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ list: [] }))));
        await expect(getSnapshot(URL_OF, undefined)).rejects.toThrow('unexpected format');
    });
});

describe('upstream failures', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    test('a hanging upstream request fails after UPSTREAM_TIMEOUT_MS', async () => {
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => { /* never settles */ })));

        const pending = getSnapshot(URL_OF, undefined);
        const failed = expect(pending).rejects.toThrow('Upstream timed out');
        await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS);

        await failed;
    });

    test('an in-flight request older than the timeout is replaced, even if it never settles', async () => {
        // The request that started it was cancelled with its timers, so nothing settles it
        const upstream = vi.fn()
            .mockImplementationOnce(() => new Promise<Response>(() => { /* never settles */ }))
            .mockImplementation(() => Promise.resolve(Response.json({ players: [VALID] })));
        vi.stubGlobal('fetch', upstream);
        void getSnapshot(URL_OF, undefined).catch(() => { /* abandoned */ });
        await vi.advanceTimersByTimeAsync(0);

        vi.setSystemTime(Date.now() + UPSTREAM_TIMEOUT_MS + 1);
        const { players } = await getSnapshot(URL_OF, undefined);

        expect(players.map(player => player.name)).toEqual(['Steve']);
        expect(upstream).toHaveBeenCalledTimes(2);
    });

    test('the shared upstream request is kept alive with waitUntil, once', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: [VALID] }))));
        const waitUntil = vi.fn<(promise: Promise<unknown>) => void>();

        await Promise.all([getSnapshot(URL_OF, { waitUntil }), getSnapshot(URL_OF, { waitUntil })]);

        expect(waitUntil).toHaveBeenCalledTimes(1);
    });
});
