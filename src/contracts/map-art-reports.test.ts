import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import {
    isBundleType,
    MapArtBundlesSchema,
    MapArtGroupMoveSchema,
    mapArtLink,
    MapArtPieceSchema,
    type MapArtReport,
    MapArtReportSchema,
    MapArtSeenSchema,
} from './map-art-reports.js';

/**
 * An example of docs/sync-protocol.md
 * @param name - Its file name
 * @returns Its JSON
 */
function example(name: string): Record<string, unknown> {
    return JSON.parse(readFileSync(new URL(`../../docs/sync-protocol/examples/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>;
}

const LINKED = example('http-map-art.json');
const UNLINKED = example('http-map-art-unlinked.json');
const PIECE = example('http-map-art-piece.json');
const HASH = 'ed5e7a45bbc6c29b347d378dbef18583daada6d07991abdb5ba81a1ef6617ed7';
const PLACE = { x: 1, y: 64, z: 2, world: 'overworld' };

const accepts = (schema: v.GenericSchema, body: unknown): boolean => v.safeParse(schema, body).success;

/**
 * A valid report
 * @param body - A report's body
 * @returns The parsed report
 */
function parse(body: unknown): MapArtReport {
    const parsed = v.safeParse(MapArtReportSchema, body);
    if (!parsed.success) { throw new Error(parsed.issues[0].message); }
    return parsed.output;
}

describe('MapArtReportSchema', () => {
    const bundle = { item: { type: 'BUNDLE', name: 'Garden' } };

    test.each([
        ['a bundle\'s slot', { ...LINKED, ...bundle, part: 2, parts: 4 }, true],
        ['a coloured bundle\'s slot', { ...LINKED, item: { type: 'RED_BUNDLE', name: 'Garden' }, part: 0, parts: 1 }, true],
        ['a bundle without its slot', { ...LINKED, ...bundle }, false],
        ['a slot past the bundle', { ...LINKED, ...bundle, part: 4, parts: 4 }, false],
        ['a filled map with a slot', { ...LINKED, part: 0, parts: 1 }, false],
        ['another item type', { ...LINKED, item: { type: 'PAPER', name: '' } }, false],
        ['a link without its place', { ...LINKED, x: undefined }, false],
        ['a place without an item', { ...LINKED, item: undefined }, false],
        ['a picture on its own, seen somewhere', UNLINKED, true],
        ['a picture on its own, seen nowhere', { ...UNLINKED, seen: undefined }, false],
        ['colours that aren\'t base64', { ...UNLINKED, map: { id: 1, colors: 'not base64!' } }, false],
    ])('%s', (_name, body, valid) => {
        expect(accepts(MapArtReportSchema, body)).toBe(valid);
    });

    test('the largest picture it takes fits the body of POST /map-art', () => {
        const largest = {
            ...LINKED, name: 'n'.repeat(128), item: { type: 'LIGHT_GRAY_BUNDLE', name: 'n'.repeat(128) }, part: 63, parts: 64,
            seen: { x: -30_000_000, y: -64, z: -30_000_000, world: 'the_nether', kind: 'inventory' },
            map: { id: Number.MAX_SAFE_INTEGER, colors: 'A'.repeat(24_000) },
        };
        expect(accepts(MapArtReportSchema, largest)).toBe(true);
        expect(accepts(MapArtReportSchema, { ...largest, map: { id: 1, colors: 'A'.repeat(24_001) } })).toBe(false);
        expect(new TextEncoder().encode(JSON.stringify(largest)).byteLength).toBeLessThanOrEqual(SYNC_LIMITS.MAX_MAP_ART_BYTES);
    });
});

describe('mapArtLink', () => {
    test('a linked picture shows the shop\'s item; one on its own none', () => {
        expect(mapArtLink(parse(LINKED))).toEqual({ x: LINKED['x'], y: LINKED['y'], z: LINKED['z'], world: LINKED['world'], type: 'FILLED_MAP', name: 'Sunset', part: undefined, parts: undefined });
        expect(mapArtLink(parse(UNLINKED))).toBeUndefined();
    });

    test('a bundle\'s slot keeps its part, and a name left out is empty', () => {
        expect(mapArtLink(parse({ ...LINKED, item: { type: 'BUNDLE' }, part: 1, parts: 3 }))).toMatchObject({ type: 'BUNDLE', name: '', part: 1, parts: 3 });
    });
});

test.each([['BUNDLE', true], ['RED_BUNDLE', true], ['LIGHT_GRAY_BUNDLE', true], ['FILLED_MAP', false], ['BUNDLE_OF_JOY', false]])('isBundleType(%s) is %s: a bundle of any colour, nothing else', (type, bundle) => {
    expect(isBundleType(type)).toBe(bundle);
});

describe('pieces', () => {
    test('the example lays out 2 × 2 frames, one empty', () => {
        expect(accepts(MapArtPieceSchema, PIECE)).toBe(true);
    });

    test.each([
        ['too few cells', { ...PIECE, width: 3 }],
        ['fewer than two maps', { ...PIECE, width: 2, height: 1, cells: [{ hash: HASH, rotation: 0 }, null] }],
        ['a side past the limit', { ...PIECE, width: SYNC_LIMITS.MAX_PIECE_SIDE + 1, height: 1, cells: Array.from({ length: SYNC_LIMITS.MAX_PIECE_SIDE + 1 }, () => ({ hash: HASH, rotation: 0 })) }],
        ['a quarter turn too many', { ...PIECE, cells: [{ hash: HASH, rotation: 4 }, null, null, { hash: HASH, rotation: 0 }] }],
    ])('refuses %s', (_name, body) => {
        expect(accepts(MapArtPieceSchema, body)).toBe(false);
    });

    test('a layout arranged by hand has no place', () => {
        expect(accepts(MapArtPieceSchema, { ...PIECE, seen: undefined })).toBe(true);
    });
});

describe('MapArtSeenSchema', () => {
    test('1 to 32 places of pictures and pieces; a list left out is empty', () => {
        expect(v.safeParse(MapArtSeenSchema, { pieces: [{ key: HASH, seen: PLACE }] }).output).toEqual({ pictures: [], pieces: [{ key: HASH, seen: PLACE }] });
        expect(accepts(MapArtSeenSchema, {})).toBe(false);
        const places = (count: number): unknown => Array.from({ length: count }, () => ({ hash: HASH, seen: PLACE }));
        expect(accepts(MapArtSeenSchema, { pictures: places(SYNC_LIMITS.MAX_SEEN_PLACES) })).toBe(true);
        expect(accepts(MapArtSeenSchema, { pictures: places(SYNC_LIMITS.MAX_SEEN_PLACES), pieces: [{ key: HASH, seen: PLACE }] })).toBe(false);
    });
});

describe('MapArtGroupMoveSchema', () => {
    test('moves each map once, to a group id of 8 to 32 characters or back to the colours', () => {
        expect(accepts(MapArtGroupMoveSchema, { maps: [HASH], to: 'group_01' })).toBe(true);
        expect(accepts(MapArtGroupMoveSchema, { maps: [HASH] })).toBe(true);
        expect(accepts(MapArtGroupMoveSchema, { maps: [HASH, HASH] })).toBe(false);
        expect(accepts(MapArtGroupMoveSchema, { maps: [] })).toBe(false);
        expect(accepts(MapArtGroupMoveSchema, { maps: [HASH], to: 'short' })).toBe(false);
    });
});

describe('MapArtBundlesSchema', () => {
    const BUNDLES = example('http-map-art-bundles.json');

    test('only bundles, each holding 1 to 64 maps', () => {
        expect(accepts(MapArtBundlesSchema, BUNDLES)).toBe(true);
        expect(accepts(MapArtBundlesSchema, { ...BUNDLES, bundles: [{ type: 'FILLED_MAP', maps: 1 }] })).toBe(false);
        expect(accepts(MapArtBundlesSchema, { ...BUNDLES, bundles: [{ type: 'BUNDLE', maps: 0 }] })).toBe(false);
        expect(accepts(MapArtBundlesSchema, { ...BUNDLES, bundles: [{ type: 'BUNDLE', maps: SYNC_LIMITS.MAX_BUNDLE_MAPS + 1 }] })).toBe(false);
        expect(accepts(MapArtBundlesSchema, { ...BUNDLES, bundles: [] })).toBe(false);
    });
});
