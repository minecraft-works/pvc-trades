import { deflateRawSync } from 'node:zlib';

import { describe, expect, test } from 'vitest';

import { MAP_PICTURE_BYTES } from '../../src/contracts/map-colors.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import { signMapPictures } from './map-signatures.js';
import { canTwinMapPictures, twinMapPictures } from './map-twins.js';
import { replayingClient, stubClient } from './stub-client.js';

const MIGRATIONS = new URL('../../workers/history/migrations', import.meta.url);
const WATER = 4 * 12 + 2;
const GRASS = 4 + 2;
const [A, B, C] = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)] as const;

/**
 * Store a picture as the sync Worker does: water, with some pixels of grass
 * @param database - Stub database
 * @param hash - Its hash
 * @param grass - How many pixels of grass, from the first
 */
function store(database: D1Stub, hash: string, grass: number): void {
    const indices = Uint8Array.from({ length: MAP_PICTURE_BYTES }, (_unused, pixel) => (pixel < grass ? GRASS : WATER));
    database.rows('INSERT INTO map_picture (hash, colors, first_seen) VALUES (?, ?, 0)', hash, deflateRawSync(indices).toString('base64'));
}

describe('near copies of map art pictures', () => {
    test('compares each signed picture once and keeps the near copies, up to 5 %', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = replayingClient(stubClient(database));
        store(database, A, 0);
        store(database, B, 12);
        store(database, C, MAP_PICTURE_BYTES / 2);
        await signMapPictures(client);

        expect(await canTwinMapPictures(client)).toBe(true);
        expect(await twinMapPictures(client)).toEqual({ compared: 3, pairs: 1 });
        expect(database.rows('SELECT a, b, pixels FROM map_twin')).toEqual([{ a: A, b: B, pixels: 12 }]);
        expect(await twinMapPictures(client)).toEqual({ compared: 0, pairs: 0 });
    });

    test('a picture signed later is compared with the others then', async () => {
        const database = createD1Stub(MIGRATIONS);
        store(database, A, 0);
        await signMapPictures(stubClient(database));
        await twinMapPictures(stubClient(database));
        store(database, B, 3);

        expect(await twinMapPictures(stubClient(database))).toEqual({ compared: 0, pairs: 0 });
        await signMapPictures(stubClient(database));
        expect(await twinMapPictures(stubClient(database))).toEqual({ compared: 1, pairs: 1 });
    });

    test('waits for migration 0017', async () => {
        const database = createD1Stub(MIGRATIONS);
        database.rows('DROP INDEX map_picture_untwinned');
        database.rows('ALTER TABLE map_picture DROP COLUMN twinned');

        expect(await canTwinMapPictures(stubClient(database))).toBe(false);
    });
});
