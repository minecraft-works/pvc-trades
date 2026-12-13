import { deflateRawSync } from 'node:zlib';

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { MAP_PICTURE_BYTES } from '../../src/contracts/map-colors.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Database } from './d1.js';
import { buildMapArtIndex } from './map-art-index.js';
import { PART_LENGTH, REBUILD_INTERVAL_MS, respondMapArtIndex, splitIntoParts } from './map-art-index-store.js';

const NOW = 1_800_000_000_000;
const COLORS = deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES).fill(5)).toString('base64');
/** The tables the index lists */
const LISTED = /\bFROM (?:map_art|map_gallery|map_piece|map_place|map_bundle)\b/u;

let database: D1Stub;

beforeEach(() => {
    database = createD1Stub(new URL('migrations', import.meta.url));
});

/**
 * Put a picture in the gallery
 * @param hash - Its hash
 * @param options - Its name, and whether it is pending
 * @param options.name - Its name
 * @param options.pending - Whether its account is not trusted yet
 */
function addPicture(hash: string, { name = 'Chess', pending = false }: { readonly name?: string; readonly pending?: boolean } = {}): void {
    database.rows('INSERT OR IGNORE INTO map_picture (hash, colors, first_seen) VALUES (?, ?, ?)', hash, COLORS, NOW);
    database.rows(`INSERT INTO map_gallery (hash, name, world, x, y, z, map_id, account, reported_at, pending)
        VALUES (?, ?, 'overworld', 1, 64, 1, 1, 'acct', ?, ?)`, hash, name, NOW, pending ? 1 : 0);
}

/**
 * A 64-character hash
 * @param index - Distinguishes it
 * @returns Lowercase hex
 */
function hashOf(index: number): string {
    return index.toString(16).padStart(64, '0');
}

/**
 * `GET /map-art` from the store
 * @param now - Current time (ms since the epoch)
 * @param headers - Request headers
 * @returns Status, entity tag and text
 */
async function get(now: number, headers: Record<string, string> = {}): Promise<{ status: number; etag: string; text: string }> {
    const response = await respondMapArtIndex(new Request('https://pvc-history.test/map-art', { headers }), database, now);
    return { status: response.status, etag: response.headers.get('ETag') ?? '', text: await response.text() };
}

function isDirty(): boolean {
    return database.rows('SELECT dirty FROM map_art_index')[0]?.['dirty'] === 1;
}

describe('the stored map art index', () => {
    test('a GET reads the state row by its key and the stored parts, never the tables the index lists', async () => {
        addPicture(hashOf(1));
        const built = await get(NOW);
        database.executed.length = 0;

        const stored = await get(NOW + 1000);

        expect(stored).toEqual(built);
        expect(database.executed).toHaveLength(2);
        expect(database.executed.filter(sql => LISTED.test(sql))).toEqual([]);
        const [state, parts] = database.executed.map(sql => database.rows(`EXPLAIN QUERY PLAN ${sql}`).map(row => String(row['detail'])));
        expect(state).toEqual([expect.stringMatching(/^SEARCH map_art_index USING INTEGER PRIMARY KEY/u)]);
        expect(parts?.some(detail => detail.includes('map_art_index_part'))).toBe(true);
    });

    test('a current copy gets 304 after reading the state row only', async () => {
        addPicture(hashOf(1));
        const { etag } = await get(NOW);
        database.executed.length = 0;

        const current = await get(NOW + 1000, { 'If-None-Match': `W/${etag}` });

        expect(current.status).toBe(304);
        expect(database.executed).toHaveLength(1);
    });

    test('a published change marks it dirty; it is served as stored until five minutes after its last build, then rebuilt once', async () => {
        addPicture(hashOf(1));
        const first = await get(NOW);
        addPicture(hashOf(2));

        expect(isDirty()).toBe(true);
        expect(await get(NOW + REBUILD_INTERVAL_MS - 1)).toEqual(first);
        const rebuilt = await get(NOW + REBUILD_INTERVAL_MS);
        const expected = await buildMapArtIndex(database);
        database.executed.length = 0;
        const after = await get(NOW + REBUILD_INTERVAL_MS + 1);

        expect(rebuilt.etag).not.toBe(first.etag);
        expect(rebuilt.text).toBe(expected);
        expect(after).toEqual(rebuilt);
        expect(database.executed.filter(sql => LISTED.test(sql))).toEqual([]);
        expect(isDirty()).toBe(false);
    });

    test('pending rows never mark it dirty; published rows of every listed table do', async () => {
        await get(NOW);
        addPicture(hashOf(1), { pending: true });
        database.rows('INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES (?, \'overworld\', 0, 64, 0, \'acct\', ?, 1)', hashOf(1), NOW);
        database.rows('INSERT INTO map_bundle (world, x, y, z, type, name, maps, account, reported_at, pending) VALUES (\'overworld\', 0, 64, 0, \'BUNDLE\', \'B\', 2, \'acct\', ?, 1)', NOW);
        database.rows(`INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending)
            VALUES (?, 1, 1, '[null]', 'P', '', 0, 0, 0, 'acct', ?, 1)`, hashOf(9), NOW);
        database.rows(`INSERT INTO map_art_pending (account, world, x, y, z, type, name, part, hash, parts, map_id, reported_at)
            VALUES ('acct', 'overworld', 0, 64, 0, 'FILLED_MAP', 'S', 0, ?, 0, 1, ?)`, hashOf(1), NOW);
        expect(isDirty()).toBe(false);

        const published = [
            'UPDATE map_gallery SET pending = 0',
            'UPDATE map_place SET pending = 0',
            'UPDATE map_bundle SET pending = 0',
            'UPDATE map_piece SET pending = 0',
            'INSERT INTO map_art SELECT world, x, y, z, type, name, part, hash, parts, map_id, account, reported_at FROM map_art_pending',
            'DELETE FROM map_art',
            'DELETE FROM map_place',
        ];
        for (const sql of published) {
            database.exec('UPDATE map_art_index SET dirty = 0');
            database.exec(sql);
            expect([sql, isDirty()]).toEqual([sql, true]);
        }
    });

    test('of two requests that find it due, one rebuilds it', async () => {
        addPicture(hashOf(1));

        const answers = await Promise.all([get(NOW), get(NOW)]);

        expect(answers[0]).toEqual(answers[1]);
        expect(database.executed.filter(sql => sql.startsWith('INSERT INTO map_art_index_part'))).toHaveLength(1);
    });

    test('a failed build marks it dirty again, so the next request tries again', async () => {
        const error = new Error('D1 down');
        const failing: D1Database = { ...database, prepare: (sql: string) => {
            if (sql.includes('FROM map_gallery')) { throw error; }
            return database.prepare(sql);
        } };

        await expect(respondMapArtIndex(new Request('https://pvc-history.test/map-art'), failing, NOW)).rejects.toBe(error);

        expect(isDirty()).toBe(true);
    });

    test('a failed store is logged and the built index served all the same', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });
        addPicture(hashOf(1));
        const failing: D1Database = { ...database, batch: () => Promise.reject(new Error('too large')) };

        const response = await respondMapArtIndex(new Request('https://pvc-history.test/map-art'), failing, NOW);

        expect(await response.text()).toBe(await buildMapArtIndex(database));
        expect(isDirty()).toBe(true);
        expect(logged).toHaveBeenCalled();
        logged.mockRestore();
    });

    test('an index larger than a D1 row is stored in parts and read back whole, multi-byte names included', async () => {
        for (let index = 0; index < 2600; index += 1) { addPicture(hashOf(index), { name: `Bild ${String(index)} 🌸é` }); }
        const built = await get(NOW);

        const stored = await get(NOW + 1000);

        expect(built.text.length).toBeGreaterThan(PART_LENGTH);
        expect(database.rows('SELECT count(*) AS parts FROM map_art_index_part')).toEqual([{ parts: Math.ceil(built.text.length / PART_LENGTH) }]);
        expect(stored).toEqual(built);
    });
});

describe('splitIntoParts', () => {
    test('cuts a text into parts of at most the length, in order', () => {
        expect(splitIntoParts('abcdefg', 3)).toEqual(['abc', 'def', 'g']);
        expect(splitIntoParts('', 3)).toEqual([]);
    });

    test('never between the two halves of a code point past U+FFFF', () => {
        const parts = splitIntoParts('ab🌸cd🌸', 3);

        expect(parts).toEqual(['ab', '🌸c', 'd🌸']);
        expect(parts.join('')).toBe('ab🌸cd🌸');
    });
});
