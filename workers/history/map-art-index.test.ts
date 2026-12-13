import * as v from 'valibot';
import { beforeEach, describe, expect, test } from 'vitest';

import { MapArtIndexSchema } from '../../src/contracts/map-art-index.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import {
    A, addToGallery, B, C, day, DAY_MS, EVERYTHING_ETAG, insertItemPicture, NOW_MS, seedEverything,
} from '../../tests/helpers/map-art-fixtures.js';
import { buildMapArtIndex, mapArtEntityTag } from './map-art-index.js';

let database: D1Stub;

beforeEach(() => {
    database = createD1Stub(new URL('migrations', import.meta.url));
});

async function built(): Promise<unknown> {
    return JSON.parse(await buildMapArtIndex(database));
}

describe('the map art index', () => {
    test('is byte for byte what the game mod read before it was stored: its entity tag hashes the exact text', async () => {
        seedEverything(database);

        const text = await buildMapArtIndex(database);

        expect(await mapArtEntityTag(text)).toBe(EVERYTHING_ETAG);
        const body: unknown = JSON.parse(text);
        expect(v.safeParse(MapArtIndexSchema, body).success).toBe(true);
        expect(body).toMatchObject({
            shops: [{ items: [{ name: 'Garden', pictures: [null, C, null] }, { name: 'Sunset' }, { name: 'Fish' }] }, { world: 'the_nether' }],
            gallery: [{ hash: A }, { hash: B }],
            pieces: [{ name: 'Wall' }],
        });
    });

    test('lists the published pictures by shop and item: a name newest first, a bundle by slot', async () => {
        insertItemPicture(database, { hash: A, reportedAt: NOW_MS - 1000 });
        insertItemPicture(database, { hash: B });
        insertItemPicture(database, { type: 'BUNDLE', name: 'Garden', part: 2, parts: 3, hash: C });
        insertItemPicture(database, { hash: C, name: 'Hidden', pending: true });

        const body = await built();

        expect(body).toEqual({ v: 1, shops: [{ x: -56, y: 66, z: 55, world: 'overworld', items: [
            { type: 'BUNDLE', name: 'Garden', pictures: [null, null, C] },
            { type: 'FILLED_MAP', name: 'Sunset', pictures: [B, A] },
        ] }], gallery: [], pieces: [] });
        expect(v.safeParse(MapArtIndexSchema, body).success).toBe(true);
    });

    test('is empty before any picture', async () => {
        expect(await built()).toEqual({ v: 1, shops: [], gallery: [], pieces: [] });
    });

    test('the gallery lists every published picture, newest first, with where it was seen and the day it was first found', async () => {
        addToGallery(database, { hash: A, name: 'Chess', seen: [812, 70, -1204], reportedAt: NOW_MS - 5000 });
        addToGallery(database, { hash: B, name: '', reportedAt: NOW_MS });
        addToGallery(database, { hash: C, name: 'Hidden', pending: true });

        const body = await built();

        expect(body).toMatchObject({ gallery: [
            { hash: B, name: '', at: day(NOW_MS), first: day(NOW_MS) },
            { hash: A, name: 'Chess', seen: { x: 812, y: 70, z: -1204, world: 'overworld' }, at: day(NOW_MS - 5000), first: day(NOW_MS) },
        ] });
        expect(v.safeParse(MapArtIndexSchema, body).success).toBe(true);
    });

    test('lists the item frames each picture hangs in, newest first', async () => {
        addToGallery(database, { hash: A, name: 'Framed' });
        database.rows(`INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES
            (?1, 'overworld', 10, 64, 0, 'acct', ?2, 0), (?1, 'the_nether', 3, 70, 1, 'acct', ?3, 0), (?1, 'overworld', 99, 64, 0, 'acct', ?3, 1)`,
        A, NOW_MS - DAY_MS, NOW_MS);

        expect(await built()).toMatchObject({ gallery: [{ hash: A, places: [
            { x: 3, y: 70, z: 1, world: 'the_nether', at: day(NOW_MS) },
            { x: 10, y: 64, z: 0, world: 'overworld', at: day(NOW_MS - DAY_MS) },
        ] }] });
    });

    test('a bundle a trade window showed lists its slots, empty, at its shop or at a place of its own', async () => {
        insertItemPicture(database, { hash: A });
        database.rows(`INSERT INTO map_bundle (world, x, y, z, type, name, maps, account, reported_at, pending) VALUES
            ('overworld', -56, 66, 55, 'BUNDLE', 'Fish', 2, 'acct', ?1, 0), ('overworld', -56, 66, 55, 'FILLED_MAP', 'Sunset', 4, 'acct', ?1, 0),
            ('the_end', 1, 2, 3, 'BUNDLE', 'Void', 1, 'acct', ?1, 0), ('the_end', 1, 2, 3, 'BUNDLE', 'Waiting', 1, 'acct', ?1, 1)`, NOW_MS);

        expect(await built()).toMatchObject({ shops: [
            { world: 'overworld', items: [{ type: 'FILLED_MAP', name: 'Sunset', pictures: [A] }, { type: 'BUNDLE', name: 'Fish', pictures: [null, null] }] },
            { x: 1, y: 2, z: 3, world: 'the_end', items: [{ type: 'BUNDLE', name: 'Void', pictures: [null] }] },
        ] });
    });
});
