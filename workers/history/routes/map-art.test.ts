import { beforeEach, describe, expect, test } from 'vitest';

import { createD1Stub, type D1Stub } from '../../../tests/helpers/d1-stub.js';
import {
    A, addToGallery, B, C, colors, EVERYTHING_ETAG, insertItemPicture, NOW_MS, seedEverything,
} from '../../../tests/helpers/map-art-fixtures.js';
import worker from '../index.js';

const SITE = 'https://minecraft-works.github.io';

let database: D1Stub;
let env: { DB: D1Stub; ALLOWED_ORIGINS: string };

beforeEach(() => {
    database = createD1Stub(new URL('../migrations', import.meta.url));
    env = { DB: database, ALLOWED_ORIGINS: SITE };
});

async function statusOf(request: Promise<Response>): Promise<number> {
    const response = await request;
    return response.status;
}

function get(path: string, headers: Record<string, string> = {}): Promise<Response> {
    return worker.fetch(new Request(`https://pvc-history.test${path}`, { headers }), env);
}

describe('GET /map-art', () => {
    test('serves the index byte for byte as built, then as stored (ADR-055)', async () => {
        seedEverything(database);

        const response = await get('/map-art');
        const text = await response.text();
        const stored = await get('/map-art');

        expect(response.headers.get('ETag')).toBe(EVERYTHING_ETAG);
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=900, stale-while-revalidate=3600');
        expect(await stored.text()).toBe(text);
        expect(stored.headers.get('ETag')).toBe(EVERYTHING_ETAG);
        expect(database.rows('SELECT etag FROM map_art_index')).toEqual([{ etag: EVERYTHING_ETAG }]);
    });

    test('answers 304 for a current copy, and a new picture changes the entity tag once the index is rebuilt', async () => {
        insertItemPicture(database, { hash: A });
        const first = await get('/map-art');
        const etag = first.headers.get('ETag') ?? '';

        expect(await statusOf(get('/map-art', { 'If-None-Match': etag }))).toBe(304);
        insertItemPicture(database, { hash: B });
        // Five minutes later, when a dirty index is rebuilt (ADR-055)
        database.rows('UPDATE map_art_index SET built_at = built_at - 300000');
        expect(await statusOf(get('/map-art', { 'If-None-Match': etag }))).toBe(200);
    });

    test.each([
        ['/map-art?all', 'map-art takes no query'],
        ['/map-art/groups?all', 'map-art/groups takes no query'],
        ['/map-art/signatures?all', 'map-art/signatures takes no query'],
        [`/map-art/${'a'.repeat(64)}?x`, 'a map art picture takes no query'],
    ])('%s: 400, each map art route takes no query', async (path, message) => {
        const response = await get(path);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: message });
    });
});

describe('GET /map-art/<hash>', () => {
    test('serves a published picture as raw deflate, cached for good', async () => {
        insertItemPicture(database, { hash: A });

        const response = await get(`/map-art/${A}`);

        expect(response.status).toBe(200);
        expect(Object.fromEntries(response.headers)).toEqual({
            'vary': 'Origin', 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable',
        });
        expect(Buffer.from(await response.arrayBuffer()).toString('base64')).toBe(colors(5));
    });

    test('serves a picture published in the gallery only; 404 for a pending, unknown or malformed one', async () => {
        addToGallery(database, { hash: A, name: 'Chess' });
        addToGallery(database, { hash: C, name: 'Hidden', pending: true });
        insertItemPicture(database, { hash: B, pending: true });

        expect(await statusOf(get(`/map-art/${A}`))).toBe(200);
        expect(await statusOf(get(`/map-art/${B}`))).toBe(404);
        expect(await statusOf(get(`/map-art/${C}`))).toBe(404);
        expect(await statusOf(get(`/map-art/${'d'.repeat(64)}`))).toBe(404);
        expect(await statusOf(get('/map-art/not-a-hash'))).toBe(404);
    });
});

describe('GET /map-art/signatures', () => {
    test('the signatures of the published pictures, in the gallery or a shown larger picture', async () => {
        const D = 'd'.repeat(64);
        const E = 'e'.repeat(64);
        addToGallery(database, { hash: A, name: 'Signed' });
        addToGallery(database, { hash: B, name: 'Hidden', pending: true });
        addToGallery(database, { hash: C, name: 'Not signed yet' });
        addToGallery(database, { hash: D, name: 'Not a picture' });
        insertItemPicture(database, { hash: E, pending: true });
        database.rows(`INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending)
            VALUES (?1, 1, 1, ?2, 'Wall', 'overworld', 0, 64, 0, 'acct', ?3, 0)`, 'f'.repeat(64), JSON.stringify([[E, 0]]), NOW_MS);
        database.rows('INSERT INTO map_piece_cell (key, hash) VALUES (?, ?)', 'f'.repeat(64), E);
        database.rows('UPDATE map_picture SET signature = ? WHERE hash IN (?, ?, ?)', 'c2ln', A, B, E);
        database.rows('UPDATE map_picture SET signature = \'\' WHERE hash = ?', D);
        // Near copies among the published pictures only
        database.rows('INSERT INTO map_twin (a, b, pixels) VALUES (?1, ?2, 12), (?1, ?3, 40)', A, E, B);

        const response = await get('/map-art/signatures');

        expect(await response.json()).toEqual({ v: 1, signatures: { [A]: 'c2ln', [E]: 'c2ln' }, twins: [[A, E, 12]] });
        const etag = response.headers.get('ETag') ?? '';
        expect(etag).toMatch(/^"m1-[0-9a-f]{16}"$/u);
        expect(Object.fromEntries(response.headers)).toEqual({
            'vary': 'Origin', 'content-type': 'application/json', 'cache-control': 'public, max-age=3600, stale-while-revalidate=86400', etag,
        });
        expect(await statusOf(get('/map-art/signatures', { 'If-None-Match': etag }))).toBe(304);
    });
});

describe('GET /map-art/groups', () => {
    test('the groups and stacks made by hand, each with its maps or photos, cached for minutes', async () => {
        database.rows('INSERT INTO map_group (id, account, created_at) VALUES (\'g1\', \'acct\', 1), (\'g2\', \'acct\', 1)');
        database.rows('INSERT INTO map_group_member (map, group_id, account, at) VALUES (?1, \'g1\', \'acct\', 1), (?2, \'g2\', \'acct\', 1), (?3, \'g1\', \'acct\', 1)', B, C, A);
        database.rows('INSERT INTO map_stack_member (photo, stack, account, at) VALUES (?1, \'s1\', \'acct\', 1), (?2, \'s1\', \'acct\', 1), (?3, \'apart\', \'acct\', 1)', B, A, C);

        const response = await get('/map-art/groups');

        expect(await response.json()).toEqual({ v: 1, groups: { g1: [A, B], g2: [C] }, stacks: { apart: [C], s1: [A, B] } });
        expect(response.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=60');
        expect(response.headers.get('ETag')).toMatch(/^"m1-[0-9a-f]{16}"$/u);
    });
});
