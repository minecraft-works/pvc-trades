import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { BlockXZ, BlockY, Coordinate, Count, Integer, Name64, PictureHash } from './primitives.js';

const accepts = (schema: v.GenericSchema, value: unknown): boolean => v.safeParse(schema, value).success;

describe('numbers', () => {
    test('a whole number is safe and has no fraction', () => {
        expect([0, -3, Number.MAX_SAFE_INTEGER].map(value => accepts(Integer, value))).toEqual([true, true, true]);
        expect([1.5, Number.MAX_SAFE_INTEGER + 1, '1'].map(value => accepts(Integer, value))).toEqual([false, false, false]);
    });

    test('a count starts at 0', () => {
        expect(accepts(Count, 0)).toBe(true);
        expect(accepts(Count, -1)).toBe(false);
    });

    test('a coordinate may have a fraction but must be finite', () => {
        expect(accepts(Coordinate, -101.25)).toBe(true);
        expect([Number.POSITIVE_INFINITY, Number.NaN].map(value => accepts(Coordinate, value))).toEqual([false, false]);
    });
});

describe('blocks', () => {
    test('x and z stay within the world border', () => {
        expect([-30_000_000, 30_000_000].map(value => accepts(BlockXZ, value))).toEqual([true, true]);
        expect([-30_000_001, 30_000_001, 0.5].map(value => accepts(BlockXZ, value))).toEqual([false, false, false]);
    });

    test('the height is the world\'s, -64 to 320', () => {
        expect([-64, 320].map(value => accepts(BlockY, value))).toEqual([true, true]);
        expect([-65, 321].map(value => accepts(BlockY, value))).toEqual([false, false]);
    });
});

test('a name has at most its length', () => {
    expect(accepts(Name64, 'n'.repeat(64))).toBe(true);
    expect(accepts(Name64, 'n'.repeat(65))).toBe(false);
});

test('a picture hash is 64 lowercase hex digits', () => {
    const hash = 'ed5e7a45bbc6c29b347d378dbef18583daada6d07991abdb5ba81a1ef6617ed7';
    expect(accepts(PictureHash, hash)).toBe(true);
    expect([hash.toUpperCase(), hash.slice(1), `${hash}0`, hash.replace('e', 'g')].map(value => accepts(PictureHash, value))).toEqual([false, false, false, false]);
});
