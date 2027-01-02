import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { beforeEach, describe, expect, test } from 'vitest';

import { MapArtIndexSchema } from '../../src/contracts/map-art-index.js';
import { createSyncWorkerStub, type SyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import worker from '../history/index.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

const example = (name: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../docs/sync-protocol/examples/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>;

/** A 2 × 2 wall of the two example pictures, one turned, one frame empty */
const PIECE = example('http-map-art-piece.json');
const SUNSET = example('http-map-art.json');
const CHESS = example('http-map-art-unlinked.json');
const PIECE_KEY = '3b4183f22a7d3ce5defcf354e0d1b2cf25cdc7a8589fce34a7bd4ea37ae3b3ea';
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

/**
 * The status of an answer
 * @param response - The answer, on its way
 * @returns Its HTTP status
 */
async function statusOf(response: Promise<Response>): Promise<number> {
    const answer = await response;
    return answer.status;
}

function post(path: string, token: string, body: unknown): Promise<Response> {
    return stub.fetch(path, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}

/**
 * The history Worker's index, over the same database, rebuilt now as if its last build were
 * long ago (it rebuilds at most every five minutes, ADR-055)
 * @returns `GET /map-art`
 */
async function index(): Promise<unknown> {
    stub.historyDatabase.exec('UPDATE map_art_index SET built_at = 0');
    const response = await worker.fetch(new Request('https://pvc-history.test/map-art'), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
    return response.json();
}

describe('larger pictures the game mod reports', () => {
    test('lays out pictures sent before, known by the hash of its layout, and lists it in the index', async () => {
        const token = await moduleToken();
        await post('/map-art', token, SUNSET);
        await post('/map-art', token, CHESS);

        const response = await post('/map-art/piece', token, PIECE);

        expect(response.status).toBe(204);
        const body = await index();
        expect(v.safeParse(MapArtIndexSchema, body).success).toBe(true);
        expect(body).toMatchObject({ pieces: [{ key: PIECE_KEY, name: 'Sunset', width: 2, height: 2, seen: PIECE['seen'] }] });
        const picture = await worker.fetch(new Request(`https://pvc-history.test/map-art/${CHESS_HASH}`), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
        expect(picture.status).toBe(200);
    });

    test('names the pictures to send first', async () => {
        const token = await moduleToken();
        await post('/map-art', token, SUNSET);

        const response = await post('/map-art/piece', token, PIECE);

        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: 'missing-pictures', missing: [CHESS_HASH] });
        expect(stub.historyDatabase.rows('SELECT key FROM map_piece')).toEqual([]);
    });

    test.each([
        ['cells that don\'t fill the grid', { ...PIECE, width: 3 }],
        ['a single map', { ...PIECE, cells: [(PIECE['cells'] as unknown[])[0], null, null, null] }],
        ['a turn past three quarters', { ...PIECE, cells: [{ hash: CHESS_HASH, rotation: 4 }, ...(PIECE['cells'] as unknown[]).slice(1)] }],
    ])('refuses %s', async (_name, body) => {
        const token = await moduleToken();

        const response = await post('/map-art/piece', token, body);

        expect(response.status).toBe(400);
    });

    test('an untrusted account\'s piece waits, and can\'t rename a published one', async () => {
        const trusted = await moduleToken();
        const stranger = await moduleToken(false);
        await post('/map-art', trusted, SUNSET);
        await post('/map-art', trusted, CHESS);

        const waiting = await post('/map-art/piece', stranger, PIECE);
        expect(waiting.status).toBe(202);
        expect(await index()).toMatchObject({ pieces: [] });
        await post('/map-art/piece', trusted, PIECE);
        await post('/map-art/piece', stranger, { ...PIECE, name: 'Rude' });

        expect(await index()).toMatchObject({ pieces: [{ key: PIECE_KEY, name: 'Sunset' }] });
    });
});

/**
 * A browser's device token
 * @param trusted - Its account is trusted
 * @returns The token
 */
async function browserToken(trusted: boolean): Promise<string> {
    const created = await stub.fetch('/accounts', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'Chrome on Windows', kind: 'web' }) });
    const { token } = await created.json() as { token: string };
    if (trusted) { stub.env.TRUSTED_SHOP_REPORTERS = [stub.env.TRUSTED_SHOP_REPORTERS, token.split('.', 1)[0]].filter(Boolean).join(','); }
    return token;
}

/**
 * Take a larger picture off the website
 * @param token - A device's token
 * @param key - The piece's key
 * @returns The answer
 */
function remove(token: string, key: string): Promise<Response> {
    return stub.fetch(`/map-art/piece/${key}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
}

/** The example piece as a browser arranges it: no frame it was seen in */
const ARRANGED = Object.fromEntries(Object.entries(PIECE).filter(([field]) => field !== 'seen'));

describe('larger pictures arranged by hand', () => {
    test('a trusted account\'s browser saves a layout without a place; anyone else\'s browser may not', async () => {
        const module_ = await moduleToken();
        await post('/map-art', module_, SUNSET);
        await post('/map-art', module_, CHESS);

        expect(await statusOf(post('/map-art/piece', await browserToken(false), ARRANGED))).toBe(403);
        expect(await statusOf(post('/map-art/piece', await browserToken(true), ARRANGED))).toBe(204);

        const body = await index() as { pieces: readonly Record<string, unknown>[] };
        expect(body.pieces).toMatchObject([{ key: PIECE_KEY, name: 'Sunset', places: [] }]);
        expect(body.pieces[0]).not.toHaveProperty('seen');
    });

    test('a removed piece stays removed when a mod reports the wall again, and a layout saved by hand brings it back', async () => {
        const module_ = await moduleToken();
        const browser = await browserToken(true);
        await post('/map-art', module_, SUNSET);
        await post('/map-art', module_, CHESS);
        await post('/map-art/piece', module_, PIECE);

        expect(await statusOf(remove(browser, PIECE_KEY))).toBe(204);
        expect(await index()).toMatchObject({ pieces: [] });
        await post('/map-art/piece', module_, PIECE);
        expect(await index()).toMatchObject({ pieces: [] });
        await post('/map-art/piece', browser, ARRANGED);
        expect(await index()).toMatchObject({ pieces: [{ key: PIECE_KEY }] });
    });

    test('only a trusted account removes a piece, and only one the database has', async () => {
        const module_ = await moduleToken();
        await post('/map-art', module_, SUNSET);
        await post('/map-art', module_, CHESS);
        await post('/map-art/piece', module_, PIECE);

        expect(await statusOf(remove(await moduleToken(false), PIECE_KEY))).toBe(403);
        expect(await statusOf(remove(await browserToken(false), PIECE_KEY))).toBe(403);
        expect(await statusOf(remove(module_, 'a'.repeat(64)))).toBe(404);
        expect(await index()).toMatchObject({ pieces: [{ key: PIECE_KEY }] });
    });
});

/**
 * The history Worker's index as a page gets it, without moving its last build back
 * @returns `GET /map-art`
 */
async function indexAsServed(): Promise<unknown> {
    const response = await worker.fetch(new Request('https://pvc-history.test/map-art'), { DB: stub.historyDatabase, ALLOWED_ORIGINS: '' });
    return response.json();
}

describe('the stored index after an edit (ADR-055 section 3)', () => {
    test('a layout saved or removed by hand shows at the next GET; a mod\'s report waits for the next rebuild', async () => {
        const module_ = await moduleToken();
        const browser = await browserToken(true);
        await post('/map-art', module_, SUNSET);
        await post('/map-art', module_, CHESS);
        expect(await index()).toMatchObject({ pieces: [] });

        await post('/map-art/piece', module_, PIECE);
        expect(await indexAsServed()).toMatchObject({ pieces: [] });

        await post('/map-art/piece', browser, ARRANGED);
        expect(await indexAsServed()).toMatchObject({ pieces: [{ key: PIECE_KEY }] });

        expect(await statusOf(remove(browser, PIECE_KEY))).toBe(204);
        expect(await indexAsServed()).toMatchObject({ pieces: [] });
    });
});

/** The mod's other guess at the same maps: side by side, seen in another frame */
const GUESS = { name: 'Guess', seen: { x: 400, y: 70, z: 400, world: 'overworld' }, width: 2, height: 1, cells: (PIECE['cells'] as unknown[]).slice(0, 2) };

describe('a mod never undoes a layout made by hand', () => {
    test('a layout saved by hand replaces the mod\'s guesses at its maps and carries over their places', async () => {
        const module_ = await moduleToken();
        await post('/map-art', module_, SUNSET);
        await post('/map-art', module_, CHESS);
        await post('/map-art/piece', module_, GUESS);

        await post('/map-art/piece', await browserToken(true), { ...ARRANGED, name: 'By hand' });

        expect(await index()).toMatchObject({ pieces: [{ key: PIECE_KEY, name: 'By hand', places: [GUESS.seen] }] });
    });

    test('the mod\'s report of the same layout keeps the name given by hand, and adds where it hangs', async () => {
        const module_ = await moduleToken();
        await post('/map-art', module_, SUNSET);
        await post('/map-art', module_, CHESS);
        await post('/map-art/piece', await browserToken(true), { ...ARRANGED, name: 'By hand' });

        await post('/map-art/piece', module_, PIECE);

        expect(await index()).toMatchObject({ pieces: [{ key: PIECE_KEY, name: 'By hand', places: [PIECE['seen']] }] });
    });

    test('the mod\'s other layout with its maps isn\'t shown: its frame becomes a place of the one made by hand', async () => {
        const module_ = await moduleToken();
        await post('/map-art', module_, SUNSET);
        await post('/map-art', module_, CHESS);
        await post('/map-art/piece', await browserToken(true), { ...ARRANGED, name: 'By hand' });

        expect(await statusOf(post('/map-art/piece', module_, GUESS))).toBe(204);

        expect(await index()).toMatchObject({ pieces: [{ key: PIECE_KEY, name: 'By hand', places: [GUESS.seen] }] });
        expect(stub.historyDatabase.rows('SELECT key FROM map_piece')).toHaveLength(1);
    });
});
