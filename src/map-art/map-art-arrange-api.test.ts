import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { configStore } from '../stores/config-store.js';
import { type ArrangedPiece, canArrange, moveToGroup, pieceKey, removePiece, savePiece, ungroup } from './map-art-arrange-api.js';
import { loadMapArtGroups, loadMapArtIndex } from './map-art-client.js';

/**
 * An example of docs/
 * @param path - From docs/
 * @returns Its JSON
 */
function example(path: string): unknown {
    return JSON.parse(readFileSync(new URL(`../../docs/${path}`, import.meta.url), 'utf8'));
}

const SYNC = 'https://pvc-sync.test';
const TOKEN = 'secret-token';
const SUNSET = 'ed5e7a45bbc6c29b347d378dbef18583daada6d07991abdb5ba81a1ef6617ed7';
const CHESS = '754c159b5fdda4c0c54aaac33846db852cf544e1c9b35c6868172434556e42db';
/** The example index's larger picture, of Sunset and Chess */
const EXAMPLE_KEY = '3b4183f22a7d3ce5defcf354e0d1b2cf25cdc7a8589fce34a7bd4ea37ae3b3ea';

/** Each test its own history Worker: the client keeps what it loaded per URL for the page's life, also across test files */
let workers = 0;
const newWorker = (): string => `https://history-arrange-${String(++workers)}.test/`;

/**
 * A request's URL
 * @param input - What fetch was given
 * @returns Its URL
 */
const urlOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : input.toString());

const original = configStore.get();
let stored: Map<string, string>;

/**
 * Stub fetch: the history Worker serves the example index and groups, the sync Worker answers with a status
 * @param status - The sync Worker's answer
 * @returns The stub, to read its calls
 */
function stubFetch(status = 200): ReturnType<typeof vi.fn<typeof fetch>> {
    const send = vi.fn<typeof fetch>((input) => {
        const url = new URL(urlOf(input));
        if (url.origin === SYNC) { return Promise.resolve(new Response(undefined, { status })); }
        if (url.pathname === '/map-art/groups') { return Promise.resolve(Response.json({ v: 1, groups: { fire: [SUNSET] } })); }
        return Promise.resolve(Response.json(example('map-art/example-index.json')));
    });
    vi.stubGlobal('fetch', send);
    return send;
}

/**
 * The requests sent to the sync Worker
 * @param send - The fetch stub
 * @returns Each one's URL, method, token and body
 */
function syncRequests(send: ReturnType<typeof vi.fn<typeof fetch>>): readonly unknown[] {
    return send.mock.calls.filter(([input]) => new URL(urlOf(input)).origin === SYNC).map(([input, init]) => ({
        url: urlOf(input),
        method: init?.method,
        headers: init?.headers,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined,
    }));
}

beforeEach(() => {
    stored = new Map([[STORAGE_KEYS.SYNC_DEVICE, JSON.stringify({ token: TOKEN, deviceId: 'phone' })]]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null });
    configStore.set({ ...original, syncUrl: SYNC });
});

afterEach(() => {
    vi.unstubAllGlobals();
    configStore.set(original);
});

describe('who may arrange', () => {
    test('a browser paired with device sync, when there is a sync Worker', () => {
        expect(canArrange()).toBe(true);
    });

    test('not without a pairing, nor with a broken one, nor without a sync Worker', () => {
        stored.set(STORAGE_KEYS.SYNC_DEVICE, '{"token": 5}');
        expect(canArrange()).toBe(false);
        stored.set(STORAGE_KEYS.SYNC_DEVICE, 'not json');
        expect(canArrange()).toBe(false);
        stored.clear();
        expect(canArrange()).toBe(false);
        stored.set(STORAGE_KEYS.SYNC_DEVICE, JSON.stringify({ token: TOKEN, deviceId: 'phone' }));
        configStore.set(original);
        expect(canArrange()).toBe(false);
    });
});

describe('a larger picture', () => {
    const piece: ArrangedPiece = { name: 'Dusk', width: 2, height: 1, cells: [{ hash: SUNSET, rotation: 1 }, undefined] };

    test('has the key the Worker gives it', async () => {
        const examplePiece = example('sync-protocol/examples/http-map-art-piece.json') as ArrangedPiece;
        expect(await pieceKey(examplePiece)).toBe(EXAMPLE_KEY);
    });

    test('is saved with the device token, and shows at once in place of the one that shared a map', async () => {
        const history = newWorker();
        const send = stubFetch();
        await loadMapArtIndex(history);

        expect(await savePiece(history, piece)).toBe('done');

        expect(syncRequests(send)).toEqual([{
            url: `${SYNC}/map-art/piece`,
            method: 'POST',
            headers: { 'Authorization': `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
            body: { name: 'Dusk', width: 2, height: 1, cells: [{ hash: SUNSET, rotation: 1 }, null] },
        }]);
        const changed = await loadMapArtIndex(history);
        const pieces = changed?.pieces;
        expect(pieces?.map(entry => entry.key)).toEqual([await pieceKey(piece)]);
        expect(pieces?.[0]).toMatchObject({ name: 'Dusk', width: 2, height: 1, cells: [[SUNSET, 1], null] });
    });

    test('is removed from the website and the page', async () => {
        const history = newWorker();
        const send = stubFetch();
        await loadMapArtIndex(history);

        expect(await removePiece(history, EXAMPLE_KEY)).toBe('done');

        expect(syncRequests(send)).toEqual([{ url: `${SYNC}/map-art/piece/${EXAMPLE_KEY}`, method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` }, body: undefined }]);
        const changed = await loadMapArtIndex(history);
        expect(changed?.pieces).toEqual([]);
    });

    test.each([
        [401, 'not-paired'],
        [403, 'not-trusted'],
        [409, 'missing'],
        [429, 'rate-limited'],
        [500, 'failed'],
    ] as const)('a %i answer is told as %s, and the page keeps what it had', async (status, outcome) => {
        const history = newWorker();
        stubFetch(status);
        await loadMapArtIndex(history);

        expect(await savePiece(history, piece)).toBe(outcome);
        expect(await removePiece(history, EXAMPLE_KEY)).toBe(outcome);

        const kept = await loadMapArtIndex(history);
        expect(kept?.pieces.map(entry => entry.key)).toEqual([EXAMPLE_KEY]);
    });

    test('without a connection it fails, and unpaired nothing is sent', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('offline')));
        vi.stubGlobal('fetch', send);
        expect(await savePiece(newWorker(), piece)).toBe('failed');

        stored.clear();
        expect(await savePiece(newWorker(), piece)).toBe('not-paired');
        expect(send).toHaveBeenCalledTimes(1);
    });
});

describe('the groups made by hand', () => {
    test('maps moved into a group, then back to the automatic grouping', async () => {
        const history = newWorker();
        const send = stubFetch();
        await loadMapArtGroups(history);

        expect(await moveToGroup(history, [CHESS], 'fire')).toBe('done');
        expect(await loadMapArtGroups(history)).toEqual(new Map([[SUNSET, 'fire'], [CHESS, 'fire']]));
        expect(await moveToGroup(history, [SUNSET], undefined)).toBe('done');
        expect(await loadMapArtGroups(history)).toEqual(new Map([[CHESS, 'fire']]));

        expect(syncRequests(send).map(request => (request as { body: unknown }).body)).toEqual([{ maps: [CHESS], to: 'fire' }, { maps: [SUNSET] }]);
    });

    test('a group ungrouped, and one the Worker refused left as it was', async () => {
        const history = newWorker();
        const send = stubFetch();
        await loadMapArtGroups(history);

        expect(await ungroup(history, 'fire')).toBe('done');
        expect(syncRequests(send)).toEqual([{ url: `${SYNC}/map-art/groups/fire`, method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` }, body: undefined }]);
        expect(await loadMapArtGroups(history)).toEqual(new Map());

        const refused = newWorker();
        stubFetch(403);
        await loadMapArtGroups(refused);
        expect(await ungroup(refused, 'fire')).toBe('not-trusted');
        expect(await moveToGroup(refused, [CHESS], 'fire')).toBe('not-trusted');
        expect(await loadMapArtGroups(refused)).toEqual(new Map([[SUNSET, 'fire']]));
    });
});
