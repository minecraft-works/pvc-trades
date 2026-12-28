import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

import { afterEach, describe, expect, test, vi } from 'vitest';

import { MAP_PICTURE_BYTES, mapPictureHash } from '../contracts/map-colors.js';
import { changeMapArtGroups, changeMapArtIndex, loadMapArtGroups, loadMapArtIndex, loadMapArtLookup, loadMapArtSignatures, loadMapPicture } from './map-art-client.js';
import { findMapArt } from './map-art-index.js';
import { computeMapSignature, encodeMapSignature } from './map-art-signature.js';

const EXAMPLE_INDEX: unknown = JSON.parse(readFileSync(new URL('../../docs/map-art/example-index.json', import.meta.url), 'utf8'));
const SUNSET = 'ed5e7a45bbc6c29b347d378dbef18583daada6d07991abdb5ba81a1ef6617ed7';
const CHESS = '754c159b5fdda4c0c54aaac33846db852cf544e1c9b35c6868172434556e42db';

/**
 * A request's URL
 * @param input - What fetch was given
 * @returns Its URL
 */
const urlOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : input.toString());

/** Each test its own history Worker: the client keeps what it loaded per URL for the page's life, also across test files */
let workers = 0;
const newWorker = (): string => `https://history-client-${String(++workers)}.test/`;

/**
 * Stub fetch with answers by path
 * @param answers - A function per path (after the Worker's URL) giving the response
 * @returns The stub, to read its calls
 */
function stubFetch(answers: Readonly<Record<string, () => Response>>): ReturnType<typeof vi.fn<typeof fetch>> {
    const send = vi.fn<typeof fetch>((input) => {
        const path = new URL(urlOf(input)).pathname.slice(1);
        const answer = answers[path];
        return Promise.resolve(answer ? answer() : new Response(undefined, { status: 404 }));
    });
    vi.stubGlobal('fetch', send);
    return send;
}

const requested = (send: ReturnType<typeof vi.fn<typeof fetch>>): readonly string[] => send.mock.calls.map(([input]) => urlOf(input));

afterEach(() => { vi.unstubAllGlobals(); });

describe('the map art index', () => {
    test('is asked for once, for the gallery and the rows alike', async () => {
        const base = newWorker();
        const send = stubFetch({ 'map-art': () => Response.json(EXAMPLE_INDEX) });

        const index = await loadMapArtIndex(base);
        const lookup = await loadMapArtLookup(base);

        expect(requested(send)).toEqual([`${base}map-art`]);
        expect(index?.gallery.map(picture => picture.hash)).toEqual([CHESS, SUNSET]);
        const sunset = lookup && findMapArt(lookup, { resultItem: { type: 'FILLED_MAP', name: 'Sunset' }, x: -56, y: 66, z: 55, world: 'world' });
        expect(sunset?.pictures).toEqual([SUNSET]);
    });

    test('a failure or an answer that is not an index loads nothing, and the next call asks again', async () => {
        const base = newWorker();
        const send = stubFetch({ 'map-art': () => new Response('busy', { status: 503 }) });
        expect(await loadMapArtIndex(base)).toBeUndefined();

        send.mockImplementation(() => Promise.resolve(Response.json({ v: 2, shops: [] })));
        expect(await loadMapArtLookup(base)).toBeUndefined();

        send.mockImplementation(() => Promise.reject(new TypeError('offline')));
        expect(await loadMapArtIndex(base)).toBeUndefined();

        send.mockImplementation(() => Promise.resolve(Response.json(EXAMPLE_INDEX)));
        expect(await loadMapArtIndex(base)).toBeDefined();
        expect(send).toHaveBeenCalledTimes(4);
    });

    test('a change shows at once, through JSON and the schema as the Worker\'s answer would', async () => {
        const base = newWorker();
        stubFetch({ 'map-art': () => Response.json(EXAMPLE_INDEX) });
        await loadMapArtIndex(base);

        await changeMapArtIndex(base, index => ({ ...index, pieces: index.pieces.map(piece => ({ ...piece, cells: Array.from({ length: piece.cells.length }) })) }));
        const changed = await loadMapArtIndex(base);
        expect(changed?.pieces[0]?.cells).toEqual([null, null, null, null]);

        await changeMapArtIndex(base, index => ({ ...index, v: 2 }));
        const kept = await loadMapArtIndex(base);
        expect(kept?.v).toBe(1);
    });

    test('a change before the index is in changes nothing', async () => {
        const base = newWorker();
        const send = stubFetch({ 'map-art': () => Response.json(EXAMPLE_INDEX) });
        const change = vi.fn((index: unknown) => index);

        await changeMapArtIndex(base, change);

        expect(change).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
    });
});

describe('the Similar order\'s colours and groups', () => {
    test('the signatures by picture, leaving out one that cannot be read', async () => {
        const base = newWorker();
        const signature = computeMapSignature(new Uint8Array(MAP_PICTURE_BYTES).fill(5));
        const send = stubFetch({ 'map-art/signatures': () => Response.json({ v: 1, signatures: { [SUNSET]: encodeMapSignature(signature), [CHESS]: 'not a signature' } }) });

        const signatures = await loadMapArtSignatures(base);

        expect(requested(send)).toEqual([`${base}map-art/signatures`]);
        expect([...(signatures?.keys() ?? [])]).toEqual([SUNSET]);
        expect(signatures?.get(SUNSET)).toEqual(signature);
    });

    test('signatures under something other than a picture\'s hash load nothing', async () => {
        stubFetch({ 'map-art/signatures': () => Response.json({ v: 1, signatures: { Sunset: 'x' } }) });

        expect(await loadMapArtSignatures(newWorker())).toBeUndefined();
    });

    test('the groups made by hand as each map\'s group, changed in place after a move', async () => {
        const base = newWorker();
        const send = stubFetch({ 'map-art/groups': () => Response.json({ v: 1, groups: { fire: [SUNSET, CHESS] } }) });

        expect(await loadMapArtGroups(base)).toEqual(new Map([[SUNSET, 'fire'], [CHESS, 'fire']]));
        await changeMapArtGroups(base, groups => new Map([...groups].filter(([hash]) => hash !== CHESS)));

        expect(await loadMapArtGroups(base)).toEqual(new Map([[SUNSET, 'fire']]));
        expect(requested(send)).toEqual([`${base}map-art/groups`]);
    });

    test('groups that fail or are not groups load nothing', async () => {
        stubFetch({ 'map-art/groups': () => new Response(undefined, { status: 500 }) });
        expect(await loadMapArtGroups(newWorker())).toBeUndefined();

        stubFetch({ 'map-art/groups': () => Response.json({ v: 1, groups: { fire: ['Sunset'] } }) });
        expect(await loadMapArtGroups(newWorker())).toBeUndefined();
    });
});

describe('a picture', () => {
    const indices = new Uint8Array(MAP_PICTURE_BYTES).fill(5);

    test('is inflated and checked against its hash, once', async () => {
        const base = newWorker();
        const hash = await mapPictureHash(indices);
        const send = stubFetch({ [`map-art/${hash}`]: () => new Response(deflateRawSync(indices)) });

        expect(await loadMapPicture(base, hash)).toEqual(indices);
        expect(await loadMapPicture(base, hash)).toEqual(indices);
        expect(requested(send)).toEqual([`${base}map-art/${hash}`]);
    });

    test('one that is not the picture its hash names, or is missing, loads nothing', async () => {
        const base = newWorker();
        stubFetch({ [`map-art/${SUNSET}`]: () => new Response(deflateRawSync(indices)) });

        expect(await loadMapPicture(base, SUNSET)).toBeUndefined();
        expect(await loadMapPicture(base, CHESS)).toBeUndefined();
    });

    test('skips fetching when aborted and retries once a later call asks without aborting', async () => {
        const base = newWorker();
        const hash = await mapPictureHash(indices);
        const send = stubFetch({ [`map-art/${hash}`]: () => new Response(deflateRawSync(indices)) });
        const controller = new AbortController();
        controller.abort();

        expect(await loadMapPicture(base, hash, controller.signal)).toBeUndefined();
        expect(send).not.toHaveBeenCalled();

        expect(await loadMapPicture(base, hash)).toEqual(indices);
        expect(send).toHaveBeenCalledTimes(1);
    });
});
