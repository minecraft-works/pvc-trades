import { deflateRawSync } from 'node:zlib';

import { describe, expect, test } from 'vitest';

import { MAP_PICTURE_BYTES } from '../../src/contracts/map-colors.js';
import { computeMapSignature, decodeMapSignature } from '../../src/map-art/map-art-signature.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import { canSignMapPictures, signMapPictures } from './map-signatures.js';
import { replayingClient, stubClient } from './stub-client.js';

const MIGRATIONS = new URL('../../workers/history/migrations', import.meta.url);
const WATER = 4 * 12 + 2;

/**
 * Store a picture as the sync Worker does
 * @param database - Stub database
 * @param hash - Its hash
 * @param colors - Base64 of its raw deflate
 */
function store(database: D1Stub, hash: string, colors: string): void {
    database.rows('INSERT INTO map_picture (hash, colors, first_seen) VALUES (?, ?, 0)', hash, colors);
}

const water = deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES).fill(WATER)).toString('base64');

describe('signing map art pictures for the Similar order', () => {
    test('signs every picture without a signature, once, and marks colours that aren\'t a picture', async () => {
        const database = createD1Stub(MIGRATIONS);
        const client = replayingClient(stubClient(database));
        store(database, 'a'.repeat(64), water);
        store(database, 'b'.repeat(64), deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES)).toString('base64'));
        store(database, 'c'.repeat(64), water);
        database.rows('UPDATE map_picture SET signature = \'kept\' WHERE hash = ?', 'c'.repeat(64));

        expect(await canSignMapPictures(client)).toBe(true);
        expect(await signMapPictures(client)).toEqual({ signed: 1, invalid: 1 });
        const rows = database.rows('SELECT hash, signature FROM map_picture ORDER BY hash');
        expect(rows.map(row => row['hash'])).toEqual(['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)]);
        expect(decodeMapSignature(String(rows[0]?.['signature']))).toEqual(computeMapSignature(new Uint8Array(MAP_PICTURE_BYTES).fill(WATER)));
        expect(rows.slice(1).map(row => row['signature'])).toEqual(['', 'kept']);
        expect(await signMapPictures(client)).toEqual({ signed: 0, invalid: 0 });
    });

    test('a backlog larger than one read is signed in several', async () => {
        const database = createD1Stub(MIGRATIONS);
        for (let at = 0; at < 5; at++) { store(database, at.toString(16).padStart(64, '0'), water); }

        expect(await signMapPictures(stubClient(database), 2)).toEqual({ signed: 5, invalid: 0 });
        expect(database.rows('SELECT count(*) AS n FROM map_picture WHERE signature IS NULL')).toEqual([{ n: 0 }]);
    });

    test('waits for migration 0013 before signing', async () => {
        const database = createD1Stub(MIGRATIONS);
        database.rows('DROP INDEX map_picture_unsigned');
        database.rows('ALTER TABLE map_picture DROP COLUMN signature');

        expect(await canSignMapPictures(stubClient(database))).toBe(false);
    });
});
