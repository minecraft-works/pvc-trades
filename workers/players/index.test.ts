import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { PlayersDataSchema } from '../../src/types.js';
import worker, { resetCache } from './index.js';

const env = { PLAYERS_UPSTREAM_URL: 'https://upstream.test/maps/tiles/players.json' };

const VALID = { uuid: 'u-1', name: 'Steve', world: 'world', x: 10, y: 64, z: -20, yaw: 90 };

function get(method = 'GET'): Request {
    return new Request('https://pvc-players.test/', { method });
}

async function readPlayers(response: Response) {
    const parsed = PlayersDataSchema.safeParse(await response.json());
    expect(parsed.success).toBe(true);
    return parsed.success ? parsed.data.players : [];
}

async function playersFor(upstreamPlayers: unknown[]): Promise<{ name: string }[]> {
    resetCache();
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ players: upstreamPlayers }))));
    return readPlayers(await worker.fetch(get(), env));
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

    test('reports upstream failures as 502', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('down', { status: 503 }))));

        const response = await worker.fetch(get(), env);

        expect(response.status).toBe(502);
    });
});
