import { deflateRawSync } from 'node:zlib';

import * as v from 'valibot';
import { beforeEach, describe, expect, test } from 'vitest';

import { MapArtIndexSchema } from '../../src/contracts/map-art-index.js';
import { MAP_PICTURE_BYTES } from '../../src/contracts/map-colors.js';
import { createD1Stub, type D1Stub } from '../../tests/helpers/d1-stub.js';
import worker from './index.js';

const SITE = 'https://minecraft-works.github.io';
const DAY_MS = 86_400_000;
const NOW_MS = 1_800_000_000_000;

/**
 * A time as the index gives it
 * @param ms - Time (ms since the epoch)
 * @returns The start of its UTC day, unix seconds
 */
function day(ms: number): number {
    return Math.floor(ms / DAY_MS) * 86_400;
}

let database: D1Stub;
let env: { DB: D1Stub; ALLOWED_ORIGINS: string };

beforeEach(() => {
    database = createD1Stub(new URL('migrations', import.meta.url));
    env = { DB: database, ALLOWED_ORIGINS: SITE };
});

/**
 * A stored picture of one colour
 * @param index - Colour index of every pixel
 * @returns Base64 of the raw deflate
 */
function colors(index: number): string {
    return deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES).fill(index)).toString('base64');
}

interface Row {
    readonly type?: string;
    readonly name?: string;
    readonly part?: number;
    readonly parts?: number;
    readonly hash: string;
    readonly reportedAt?: number;
    readonly pending?: boolean;
}

function insert(row: Row): void {
    database.rows('INSERT OR IGNORE INTO map_picture (hash, colors, first_seen) VALUES (?, ?, ?)', row.hash, colors(5), NOW_MS);
    const table = row.pending ? 'map_art_pending' : 'map_art';
    database.rows(`INSERT INTO ${table} (world, x, y, z, type, name, part, hash, parts, map_id, account, reported_at)
        VALUES ('overworld', -56, 66, 55, ?, ?, ?, ?, ?, 1, 'acct', ?)`,
    row.type ?? 'FILLED_MAP', row.name ?? 'Sunset', row.part ?? 0, row.hash, row.parts ?? 0, row.reportedAt ?? NOW_MS);
}

interface GalleryRow {
    readonly hash: string;
    readonly name: string;
    readonly seen?: readonly [number, number, number];
    readonly reportedAt?: number;
    readonly pending?: boolean;
}

function addToGallery(row: GalleryRow): void {
    database.rows('INSERT OR IGNORE INTO map_picture (hash, colors, first_seen) VALUES (?, ?, ?)', row.hash, colors(5), NOW_MS);
    const [x, y, z] = row.seen ?? [0, 0, 0];
    database.rows(`INSERT INTO map_gallery (hash, name, world, x, y, z, map_id, account, reported_at, pending)
        VALUES (?, ?, ?, ?, ?, ?, 1, 'acct', ?, ?)`,
    row.hash, row.name, row.seen ? 'overworld' : '', x, y, z, row.reportedAt ?? NOW_MS, row.pending ? 1 : 0);
}

async function statusOf(request: Promise<Response>): Promise<number> {
    const response = await request;
    return response.status;
}

function get(path: string, headers: Record<string, string> = {}): Promise<Response> {
    return worker.fetch(new Request(`https://pvc-history.test${path}`, { headers }), env);
}

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);

/**
 * Every kind of row the index reads, published and pending, at two shops and a third place
 */
function seedEverything(): void {
    insert({ hash: A, reportedAt: NOW_MS - 1000 });
    insert({ hash: B });
    insert({ type: 'BUNDLE', name: 'Garden', part: 1, parts: 3, hash: C });
    insert({ hash: C, name: 'Hidden', pending: true });
    addToGallery({ hash: A, name: 'Chess', seen: [812, 70, -1204], reportedAt: NOW_MS - 5000 });
    addToGallery({ hash: B, name: '', reportedAt: NOW_MS - 2 * DAY_MS });
    addToGallery({ hash: C, name: 'Pending', pending: true });
    const piece = 'f'.repeat(64);
    database.rows(`INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending) VALUES
        (?1, 2, 2, ?2, 'Wall', 'overworld', -55, 68, 52, 'acct', ?3, 0), (?4, 1, 1, ?5, 'Waiting', 'overworld', 0, 64, 0, 'acct', ?3, 1),
        (?6, 1, 1, 'not json', 'Broken', '', 0, 0, 0, 'acct', ?3, 0), (?7, 2, 1, ?5, 'Wrong size', 'the_nether', 1, 2, 3, 'acct', ?8, 0)`,
    piece, `[["${A}",0],null,["${B}",1],["${A}",3]]`, NOW_MS, 'e'.repeat(64), JSON.stringify([[B, 0]]), 'd'.repeat(64), '9'.repeat(64), NOW_MS - DAY_MS);
    database.rows(`INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES
        (?1, 'overworld', 10, 64, 0, 'acct', ?3, 0), (?1, 'the_nether', 3, 70, 1, 'acct', ?4, 0), (?1, 'overworld', 99, 64, 0, 'acct', ?4, 1),
        (?2, 'overworld', -55, 68, 52, 'acct', ?4, 0)`, A, piece, NOW_MS - DAY_MS, NOW_MS);
    database.rows(`INSERT INTO map_bundle (world, x, y, z, type, name, maps, account, reported_at, pending) VALUES
        ('overworld', -56, 66, 55, 'BUNDLE', 'Garden', 3, 'acct', ?1, 0), ('overworld', -56, 66, 55, 'RED_BUNDLE', 'Fish', 2, 'acct', ?1, 0),
        ('the_nether', 7, 8, 9, 'BUNDLE', 'Ocean', 1, 'acct', ?1, 0), ('the_nether', 7, 8, 9, 'BUNDLE', 'Reef', 2, 'acct', ?1, 0),
        ('overworld', 1, 1, 1, 'BUNDLE', 'Pending', 4, 'acct', ?1, 1)`, NOW_MS);
}

describe('the index body', () => {
    test('stays byte for byte what the game mod reads (its entity tag hashes the exact text), built or stored', async () => {
        seedEverything();

        const response = await get('/map-art');
        const text = await response.text();
        const stored = await get('/map-art');

        expect(response.headers.get('ETag')).toBe('"m1-6b2245f7259aed5e"');
        expect(await stored.text()).toBe(text);
        expect(stored.headers.get('ETag')).toBe('"m1-6b2245f7259aed5e"');
        expect(database.rows('SELECT etag FROM map_art_index')).toEqual([{ etag: '"m1-6b2245f7259aed5e"' }]);
        const body: unknown = JSON.parse(text);
        expect(v.safeParse(MapArtIndexSchema, body).success).toBe(true);
        expect(body).toMatchObject({
            shops: [{ items: [{ name: 'Garden', pictures: [null, C, null] }, { name: 'Sunset' }, { name: 'Fish' }] }, { world: 'the_nether' }],
            gallery: [{ hash: A }, { hash: B }],
            pieces: [{ name: 'Wall' }],
        });
    });
});

describe('GET /map-art', () => {
    test('lists the published pictures by shop and item: a name newest first, a bundle by slot', async () => {
        insert({ hash: A, reportedAt: NOW_MS - 1000 });
        insert({ hash: B });
        insert({ type: 'BUNDLE', name: 'Garden', part: 2, parts: 3, hash: C });
        insert({ hash: C, name: 'Hidden', pending: true });

        const response = await get('/map-art');
        const body: unknown = await response.json();

        expect(body).toEqual({ v: 1, shops: [{ x: -56, y: 66, z: 55, world: 'overworld', items: [
            { type: 'BUNDLE', name: 'Garden', pictures: [null, null, C] },
            { type: 'FILLED_MAP', name: 'Sunset', pictures: [B, A] },
        ] }], gallery: [], pieces: [] });
        expect(v.safeParse(MapArtIndexSchema, body).success).toBe(true);
        expect(response.headers.get('Cache-Control')).toContain('max-age=900');
    });

    test('answers 304 for a current copy, and a new picture changes the entity tag once the index is rebuilt', async () => {
        insert({ hash: A });
        const first = await get('/map-art');
        const etag = first.headers.get('ETag') ?? '';

        expect(await statusOf(get('/map-art', { 'If-None-Match': etag }))).toBe(304);
        insert({ hash: B });
        // Five minutes later, when a dirty index is rebuilt (ADR-055)
        database.rows('UPDATE map_art_index SET built_at = built_at - 300000');
        expect(await statusOf(get('/map-art', { 'If-None-Match': etag }))).toBe(200);
    });

    test('an empty index before any picture', async () => {
        const response = await get('/map-art');

        expect(await response.json()).toEqual({ v: 1, shops: [], gallery: [], pieces: [] });
    });

    test('the gallery lists every published picture, newest first, with where it was seen and the day it was first found', async () => {
        addToGallery({ hash: A, name: 'Chess', seen: [812, 70, -1204], reportedAt: NOW_MS - 5000 });
        addToGallery({ hash: B, name: '', reportedAt: NOW_MS });
        addToGallery({ hash: C, name: 'Hidden', pending: true });

        const response = await get('/map-art');
        const body: unknown = await response.json();

        expect(body).toMatchObject({ gallery: [
            { hash: B, name: '', at: day(NOW_MS), first: day(NOW_MS) },
            { hash: A, name: 'Chess', seen: { x: 812, y: 70, z: -1204, world: 'overworld' }, at: day(NOW_MS - 5000), first: day(NOW_MS) },
        ] });
        expect(v.safeParse(MapArtIndexSchema, body).success).toBe(true);
        expect(await statusOf(get(`/map-art/${A}`))).toBe(200);
        expect(await statusOf(get(`/map-art/${C}`))).toBe(404);
    });
});

describe('GET /map-art/<hash>', () => {
    test('serves a published picture as raw deflate, cached for good', async () => {
        insert({ hash: A });

        const response = await get(`/map-art/${A}`);

        expect(response.status).toBe(200);
        expect(Object.fromEntries(response.headers)).toEqual({
            'vary': 'Origin', 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable',
        });
        expect(Buffer.from(await response.arrayBuffer()).toString('base64')).toBe(colors(5));
    });

    test('404 for a pending or unknown picture', async () => {
        insert({ hash: A, pending: true });

        expect(await statusOf(get(`/map-art/${A}`))).toBe(404);
        expect(await statusOf(get(`/map-art/${B}`))).toBe(404);
        expect(await statusOf(get('/map-art/not-a-hash'))).toBe(404);
    });
});

describe('GET /map-art/signatures', () => {
    test('the signatures of the published pictures, in the gallery or a shown larger picture', async () => {
        const D = 'd'.repeat(64);
        const E = 'e'.repeat(64);
        addToGallery({ hash: A, name: 'Signed' });
        addToGallery({ hash: B, name: 'Hidden', pending: true });
        addToGallery({ hash: C, name: 'Not signed yet' });
        addToGallery({ hash: D, name: 'Not a picture' });
        insert({ hash: E, pending: true });
        database.rows(`INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending)
            VALUES (?1, 1, 1, ?2, 'Wall', 'overworld', 0, 64, 0, 'acct', ?3, 0)`, 'f'.repeat(64), JSON.stringify([[E, 0]]), NOW_MS);
        database.rows('INSERT INTO map_piece_cell (key, hash) VALUES (?, ?)', 'f'.repeat(64), E);
        database.rows('UPDATE map_picture SET signature = ? WHERE hash IN (?, ?, ?)', 'c2ln', A, B, E);
        database.rows('UPDATE map_picture SET signature = \'\' WHERE hash = ?', D);

        const response = await get('/map-art/signatures');

        expect(await response.json()).toEqual({ v: 1, signatures: { [A]: 'c2ln', [E]: 'c2ln' } });
        const etag = response.headers.get('ETag') ?? '';
        expect(etag).toMatch(/^"m1-[0-9a-f]{16}"$/u);
        expect(Object.fromEntries(response.headers)).toEqual({
            'vary': 'Origin', 'content-type': 'application/json', 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400', etag,
        });
        expect(await statusOf(get('/map-art/signatures', { 'If-None-Match': response.headers.get('ETag') ?? '' }))).toBe(304);
        expect(await statusOf(get('/map-art/signatures?all'))).toBe(400);
    });
});

test('the daily retention drops pictures nobody reported for 180 days, old pending ones and unused pictures', async () => {
    insert({ hash: A, reportedAt: NOW_MS - 181 * DAY_MS });
    insert({ hash: B, reportedAt: NOW_MS - 179 * DAY_MS });
    insert({ hash: C, pending: true, reportedAt: NOW_MS - 31 * DAY_MS });
    addToGallery({ hash: A, name: 'Old', reportedAt: NOW_MS - 181 * DAY_MS });
    addToGallery({ hash: B, name: 'Kept', reportedAt: NOW_MS - 179 * DAY_MS });
    // 03:00 UTC, when the retention runs
    const scheduledTime = Date.UTC(2027, 0, 15, 3, 40);
    const offset = scheduledTime - NOW_MS;
    database.rows('UPDATE map_art SET reported_at = reported_at + ?', offset);
    database.rows('UPDATE map_art_pending SET reported_at = reported_at + ?', offset);
    database.rows('UPDATE map_gallery SET reported_at = reported_at + ?', offset);

    await worker.scheduled({ scheduledTime }, { ...env, GITHUB_REPOSITORY: 'minecraft-works/pvc-trades' });

    expect(database.rows('SELECT hash FROM map_art')).toEqual([{ hash: B }]);
    expect(database.rows('SELECT hash FROM map_art_pending')).toEqual([]);
    expect(database.rows('SELECT hash FROM map_gallery')).toEqual([{ hash: B }]);
    expect(database.rows('SELECT hash FROM map_picture')).toEqual([{ hash: B }]);
});

test('the daily retention keeps a picture seen in an item frame lately, and drops old places', async () => {
    addToGallery({ hash: A, name: 'Framed', reportedAt: NOW_MS - 300 * DAY_MS });
    addToGallery({ hash: B, name: 'Gone', reportedAt: NOW_MS - 300 * DAY_MS });
    const place = (hash: string, x: number, reportedAt: number): void => {
        database.rows('INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES (?, \'overworld\', ?, 64, 0, \'acct\', ?, 0)', hash, x, reportedAt);
    };
    place(A, 10, NOW_MS - 10 * DAY_MS);
    place(A, 500, NOW_MS - 200 * DAY_MS);
    place(B, 10, NOW_MS - 200 * DAY_MS);
    const scheduledTime = Date.UTC(2027, 0, 15, 3, 40);
    const offset = scheduledTime - NOW_MS;
    database.rows('UPDATE map_gallery SET reported_at = reported_at + ?', offset);
    database.rows('UPDATE map_place SET reported_at = reported_at + ?', offset);

    await worker.scheduled({ scheduledTime }, { ...env, GITHUB_REPOSITORY: 'minecraft-works/pvc-trades' });

    expect(database.rows('SELECT hash FROM map_gallery')).toEqual([{ hash: A }]);
    expect(database.rows('SELECT key, x FROM map_place')).toEqual([{ key: A, x: 10 }]);
});

test('the index lists the item frames each picture hangs in, newest first', async () => {
    addToGallery({ hash: A, name: 'Framed' });
    database.rows(`INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES
        (?1, 'overworld', 10, 64, 0, 'acct', ?2, 0), (?1, 'the_nether', 3, 70, 1, 'acct', ?3, 0), (?1, 'overworld', 99, 64, 0, 'acct', ?3, 1)`,
    A, NOW_MS - DAY_MS, NOW_MS);

    const response = await get('/map-art');
    const body: unknown = await response.json();

    expect(body).toMatchObject({ gallery: [{ hash: A, places: [
        { x: 3, y: 70, z: 1, world: 'the_nether', at: day(NOW_MS) },
        { x: 10, y: 64, z: 0, world: 'overworld', at: day(NOW_MS - DAY_MS) },
    ] }] });
});
