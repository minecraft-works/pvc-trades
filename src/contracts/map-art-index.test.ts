import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import { MapArtIndexSchema } from './map-art-index.js';
import { PictureHash } from './primitives.js';

const HASH = 'a'.repeat(64);
const SHOP = { x: -56, y: 66, z: 55, world: 'overworld', items: [{ type: 'BUNDLE', name: 'Garden', pictures: [HASH, null] }] };

/**
 * An index with one piece
 * @param piece - What differs from a 1 × 1 piece
 * @returns The index
 */
function withPiece(piece: Record<string, unknown>): unknown {
    return { v: 1, shops: [], pieces: [{ key: HASH, at: 1, width: 1, height: 1, cells: [[HASH, 0]], ...piece }] };
}

const accepts = (index: unknown): boolean => v.safeParse(MapArtIndexSchema, index).success;
const row = (width: number): Record<string, unknown> => ({ width, cells: Array.from({ length: width }, () => null) });

describe('MapArtIndexSchema', () => {
    test('an index from before the gallery and pieces reads as having none; names default to empty', () => {
        const parsed = v.safeParse(MapArtIndexSchema, { v: 1, shops: [{ ...SHOP, items: [{ type: 'FILLED_MAP', pictures: [HASH] }] }] });
        expect(parsed.output).toMatchObject({ gallery: [], pieces: [], shops: [{ items: [{ name: '' }] }] });
    });

    test('a picture from before places and first has no places and no first', () => {
        const parsed = v.safeParse(MapArtIndexSchema, { v: 1, shops: [], gallery: [{ hash: HASH, at: 86_400 }] });
        expect(parsed.success && parsed.output.gallery).toEqual([{ hash: HASH, name: '', places: [], at: 86_400 }]);
    });

    test('a reader ignores fields it doesn\'t know, and keeps them', () => {
        const parsed = v.safeParse(MapArtIndexSchema, { v: 1, shops: [SHOP], groups: {} });
        expect(parsed.success).toBe(true);
        expect(parsed.output).toHaveProperty('groups');
    });

    test('another version is refused', () => {
        expect(accepts({ v: 2, shops: [] })).toBe(false);
    });

    test('a piece\'s cells fill its width × height, each a picture turned 0 to 3 times or an empty frame', () => {
        expect(accepts(withPiece({ width: 2, cells: [[HASH, 3], null] }))).toBe(true);
        expect(accepts(withPiece({ width: 2, cells: [[HASH, 0]] }))).toBe(false);
        expect(accepts(withPiece({ cells: [[HASH, 4]] }))).toBe(false);
        expect(accepts(withPiece({ cells: [[HASH, 0, 'extra']] }))).toBe(false);
    });

    test('keeps the limits and hashes of the other contracts', () => {
        expect(accepts(withPiece(row(SYNC_LIMITS.MAX_PIECE_SIDE)))).toBe(true);
        expect(accepts(withPiece(row(SYNC_LIMITS.MAX_PIECE_SIDE + 1)))).toBe(false);
        for (const key of [HASH, HASH.toUpperCase(), HASH.slice(1)]) {
            expect(accepts(withPiece({ key }))).toBe(v.is(PictureHash, key));
        }
    });
});
