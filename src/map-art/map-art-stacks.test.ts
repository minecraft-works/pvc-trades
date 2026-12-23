import { describe, expect, test } from 'vitest';

import { MAP_ART_APART } from '../contracts/map-art-reports.js';
import { MAP_PICTURE_BYTES } from '../contracts/map-colors.js';
import type { GalleryPicture, MapArtPiece } from './map-art-index.js';
import { photoDifference, stackOf, stackPhotos } from './map-art-stacks.js';
import { readTwins } from './map-art-twins.js';

/**
 * Pixels that are this share of a map
 * @param share - The share, 0 to 1
 * @returns The pixels
 */
const pixels = (share: number): number => Math.round(MAP_PICTURE_BYTES * share);

/**
 * A photo for the tests
 * @param hash - Its hash, or a larger picture's key
 * @param first - When it was found
 * @param piece - A larger picture's layout
 * @returns The photo
 */
function photo(hash: string, first = 0, piece?: MapArtPiece): GalleryPicture {
    return { hash, name: '', places: [], at: first, first, sales: [], ...(piece && { piece }) };
}

/**
 * A larger picture of two maps side by side
 * @param key - Its key
 * @param maps - Its maps, left to right
 * @param rotation - How both are turned
 * @returns The photo
 */
function wall(key: string, maps: readonly [string, string], rotation = 0): GalleryPicture {
    return photo(key, 0, { width: 2, height: 1, cells: maps.map(hash => ({ hash, rotation })) });
}

/**
 * The stacks, by hash, front first
 * @param stacked - What stackPhotos gave
 * @returns Each stack's photos
 */
function hashes(stacked: readonly GalleryPicture[]): readonly (readonly string[])[] {
    return stacked.map(front => stackOf(front).map(({ hash }) => hash));
}

describe('stacked near copies', () => {
    test('maps within 1 % of each other stack, the oldest in front; more apart they stay apart', () => {
        const twins = readTwins([['a', 'b', pixels(0.004)], ['a', 'c', pixels(0.02)]]);

        expect(hashes(stackPhotos([photo('a', 5), photo('b', 2), photo('c', 1)], twins))).toEqual([['b', 'a'], ['c']]);
    });

    test('a larger picture differs by its pixels over all its maps: one map a bit more changed still stacks', () => {
        const twins = readTwins([['l', 'l2', pixels(0.018)], ['r', 'r2', pixels(0.03)]]);

        expect(photoDifference(wall('w1', ['l', 'r']), wall('w2', ['l2', 'r']), twins)).toBeCloseTo(0.009);
        expect(photoDifference(wall('w1', ['l', 'r']), wall('w2', ['l2', 'r2']), twins)).toBeCloseTo(0.024);
    });

    test('only photos of one shape, the same squares empty and the maps turned alike compare', () => {
        const twins = readTwins([['l', 'l2', 1]]);
        const half = photo('h', 0, { width: 2, height: 1, cells: [{ hash: 'l', rotation: 0 }, undefined] });

        expect(photoDifference(wall('w1', ['l', 'r']), wall('w2', ['l2', 'r'], 1), twins)).toBeUndefined();
        expect(photoDifference(wall('w1', ['l', 'r']), half, twins)).toBeUndefined();
        expect(photoDifference(photo('l'), wall('w2', ['l2', 'r']), twins)).toBeUndefined();
    });

    test('a stack takes a photo only when it is close to every photo in it, the closest first', () => {
        const twins = readTwins([['a', 'b', pixels(0.005)], ['b', 'c', pixels(0.009)], ['a', 'c', pixels(0.015)]]);

        expect(hashes(stackPhotos([photo('a'), photo('b'), photo('c')], twins))).toEqual([['a', 'b'], ['c']]);
    });

    test('stacks made by hand and photos set apart win over the automatic ones', () => {
        const twins = readTwins([['a', 'b', 1], ['c', 'd', 1]]);
        const hand = new Map([['a', MAP_ART_APART], ['c', 'mine'], ['e', 'mine']]);

        const stacked = stackPhotos([photo('a', 1), photo('b', 2), photo('c', 3), photo('d', 4), photo('e', 5)], twins, hand);

        expect(hashes(stacked)).toEqual([['a'], ['b'], ['c', 'e'], ['d']]);
        expect(stacked.map(front => front.stack?.byHand)).toEqual([true, undefined, true, undefined]);
    });
});
