import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { beforeEach, describe, expect, test } from 'vitest';

import { MapArtIndexSchema } from '../../src/contracts/map-art-index.js';
import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import worker from '../history/index.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

const example = (name: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../docs/sync-protocol/examples/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>;

/** Sunset, seen in a trade window; Chess, seen in an item frame; a wall of both */
const SUNSET = example('http-map-art.json');
const CHESS = example('http-map-art-unlinked.json');
const PIECE = example('http-map-art-piece.json');
const SEEN = example('http-map-art-seen.json');
const SUNSET_HASH = 'ed5e7a45bbc6c29b347d378dbef18583daada6d07991abdb5ba81a1ef6617ed7';
const CHESS_HASH = '754c159b5fdda4c0c54aaac33846db852cf544e1c9b35c6868172434556e42db';

let stub: SyncWorkerStub;

beforeEach(() => {
    stub = createSyncWorkerStub();
});

async function moduleToken(trusted = true): Promise<string> {
    const created = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Fabric mod', kind: 'mod' }) });
    const { token } = await created.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, token.split('.', 1)[0]].filter(Boolean).join(','); }
    return token;
}

function post(path: string, token: string, body: unknown): Promise<Response> {
    return stub.fetch(path, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}

/** A place without its time, as a test compares it */
interface Place { readonly x: number; readonly y: number; readonly z: number; readonly world: string }

/**
 * The published places of the index, by picture hash or piece key, without their times; the
 * index rebuilt now as if its last build were long ago (it rebuilds at most every five minutes, ADR-055)
 * @returns Places by key
 */
async function places(): Promise<Record<string, readonly Place[]>> {
    stub.historyDatabase.exec('UPDATE map_art_index SET built_at = 0');
    const response = await worker.fetch(new Request('https://pvc-history.test/map-art'), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
    const parsed = v.safeParse(MapArtIndexSchema, await response.json());
    expect(parsed.issues).toBeUndefined();
    if (!parsed.success) { return {}; }
    const strip = (list: readonly (Place & { readonly at: number })[]): Place[] => list.map(({ x, y, z, world }) => ({ x, y, z, world }));
    const { gallery, pieces } = parsed.output;
    return Object.fromEntries([
        ...gallery.map(entry => [entry.hash, strip(entry.places)] as const),
        ...pieces.map(entry => [entry.key, strip(entry.places)] as const),
    ]);
}

/**
 * The published places of one picture or piece
 * @param key - Its hash or key
 * @returns Its places, without their times
 */
async function placesOf(key: string): Promise<readonly Place[] | undefined> {
    const listed = await places();
    return listed[key];
}

/**
 * A `POST /map-art/seen` body of one picture's frame
 * @param hash - The picture
 * @param place - The frame's block
 * @returns Body
 */
function seenAt(hash: string, place: Place): unknown {
    return { pictures: [{ hash, seen: place }] };
}

describe('where map art hangs', () => {
    test('a picture\'s first item frame and a piece\'s top-left frame are places; one seen in a trade window is not', async () => {
        const token = await moduleToken();
        await post('/map-art', token, SUNSET);
        await post('/map-art', token, CHESS);
        await post('/map-art/piece', token, PIECE);

        const listed = await places();

        expect(listed[SUNSET_HASH]).toEqual([]);
        expect(listed[CHESS_HASH]).toEqual([{ x: 812, y: 70, z: -1204, world: 'overworld' }]);
        expect(Object.values(listed)).toContainEqual([PIECE['seen']]);
    });

    test('frames seen later are added newest first, and places of pictures nobody sent are left out', async () => {
        const token = await moduleToken();
        await post('/map-art', token, SUNSET);
        await post('/map-art', token, CHESS);
        await post('/map-art/piece', token, PIECE);

        const response = await post('/map-art/seen', token, { ...SEEN, pictures: [...(SEEN['pictures'] as unknown[]), { hash: 'f'.repeat(64), seen: { x: 1, y: 64, z: 1, world: 'overworld' } }] });

        expect(response.status).toBe(204);
        const listed = await places();
        expect(listed[SUNSET_HASH]).toEqual([{ x: 410, y: 72, z: -930, world: 'overworld' }]);
        expect(listed[CHESS_HASH]).toHaveLength(2);
        expect(listed[CHESS_HASH]).toContainEqual({ x: 13, y: 79, z: -96, world: 'the_nether' });
        expect(Object.values(listed).flat()).toContainEqual({ x: -616, y: 38, z: -3712, world: 'overworld' });
        expect(stub.historyDatabase.rows(`SELECT key FROM map_place WHERE key = '${'f'.repeat(64)}'`)).toEqual([]);
    });

    test('a frame within 8 blocks of a known place is that place, moved', async () => {
        const token = await moduleToken();
        await post('/map-art', token, CHESS);

        await post('/map-art/seen', token, seenAt(CHESS_HASH, { x: 820, y: 70, z: -1200, world: 'overworld' }));
        await post('/map-art/seen', token, seenAt(CHESS_HASH, { x: 820, y: 70, z: -1200, world: 'the_nether' }));

        // Two reports in one millisecond tie on time: the order is not the point here
        const listed = await placesOf(CHESS_HASH);
        expect(listed).toHaveLength(2);
        expect(listed).toEqual(expect.arrayContaining([
            { x: 820, y: 70, z: -1200, world: 'the_nether' },
            { x: 820, y: 70, z: -1200, world: 'overworld' },
        ]));
    });

    test('keeps the newest 10 places of a picture', async () => {
        const token = await moduleToken();
        await post('/map-art', token, CHESS);

        for (let index = 1; index <= 11; index++) {
            await post('/map-art/seen', token, seenAt(CHESS_HASH, { x: index * 100, y: 64, z: 0, world: 'overworld' }));
        }

        const listed = await placesOf(CHESS_HASH) ?? [];
        expect(listed).toHaveLength(10);
        expect(listed.map(place => place.x)).not.toContain(812);
        expect(listed.map(place => place.x)).not.toContain(100);
    });

    test('an untrusted account\'s places wait, can\'t move a published one, and publish once it is trusted', async () => {
        const trusted = await moduleToken();
        await post('/map-art', trusted, CHESS);
        const stranger = await moduleToken(false);

        const waiting = await post('/map-art/seen', stranger, seenAt(CHESS_HASH, { x: 815, y: 70, z: -1204, world: 'overworld' }));
        await post('/map-art/seen', stranger, seenAt(CHESS_HASH, { x: 2000, y: 70, z: 0, world: 'overworld' }));

        expect(waiting.status).toBe(202);
        expect(await placesOf(CHESS_HASH)).toEqual([{ x: 812, y: 70, z: -1204, world: 'overworld' }]);
        stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, stranger.split('.', 1)[0]].join(',');
        await post('/map-art/seen', stranger, seenAt(CHESS_HASH, { x: 3000, y: 70, z: 0, world: 'overworld' }));
        const listed = await placesOf(CHESS_HASH);
        expect(listed).toContainEqual({ x: 2000, y: 70, z: 0, world: 'overworld' });
        expect(listed).toContainEqual({ x: 3000, y: 70, z: 0, world: 'overworld' });
    });

    test.each([
        ['no places', {}],
        ['too many places', { pictures: Array.from({ length: 33 }, () => ({ hash: CHESS_HASH, seen: CHESS['seen'] })) }],
        ['a world that isn\'t one', seenAt(CHESS_HASH, { x: 1, y: 64, z: 1, world: 'nowhere' })],
    ])('refuses %s', async (_name, body) => {
        const token = await moduleToken();

        const response = await post('/map-art/seen', token, body);

        expect(response.status).toBe(400);
    });
});
