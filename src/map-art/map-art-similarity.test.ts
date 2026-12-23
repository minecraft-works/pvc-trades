import { describe, expect, test } from 'vitest';

import { MAP_PICTURE_BYTES, MAP_SIZE } from '../contracts/map-colors.js';
import { similarGroups } from './map-art-grouping.js';
import type { GalleryPicture, MapArtPiece } from './map-art-index.js';
import { computeMapSignature, type MapSignature } from './map-art-signature.js';
import { nearestPhotos, photoColors, similarPath } from './map-art-similarity.js';

const RED = 4 * 4 + 2;
const DARK_RED = 4 * 4 + 1;
const WATER = 4 * 12 + 2;
const DEEP_WATER = 4 * 12 + 1;

/**
 * A signature of a picture drawn pixel by pixel
 * @param colour - Colour index at a pixel
 * @returns Its signature
 */
function signed(colour: (x: number, y: number) => number): MapSignature {
    return computeMapSignature(Uint8Array.from({ length: MAP_PICTURE_BYTES }, (_unused, pixel) => colour(pixel % MAP_SIZE, Math.floor(pixel / MAP_SIZE))));
}

/**
 * A photo for the tests
 * @param hash - Its hash, or a larger picture's key
 * @param piece - A larger picture's layout
 * @returns The photo
 */
function photo(hash: string, piece?: MapArtPiece): GalleryPicture {
    return { hash, name: hash, places: [], at: 0, first: 0, sales: [], ...(piece && { piece }) };
}

const signatures = new Map<string, MapSignature>([
    ['red', signed(() => RED)],
    ['dark-red', signed((x, y) => ((x + y) % 3 === 0 ? DARK_RED : RED))],
    ['water', signed(() => WATER)],
    ['deep-water', signed((x, y) => ((x + y) % 3 === 0 ? DEEP_WATER : WATER))],
    ['dotted-red', signed((x, y) => ((x * y) % 5 === 0 ? DARK_RED : RED))],
    ['dotted-water', signed((x, y) => ((x * y) % 5 === 0 ? DEEP_WATER : WATER))],
    ['red-left', signed(x => (x < MAP_SIZE / 2 ? RED : WATER))],
    ['red-right', signed(x => (x < MAP_SIZE / 2 ? WATER : RED))],
]);

const colorsOf = (picture: GalleryPicture): ReturnType<typeof photoColors> => photoColors(picture, signatures);

/**
 * The photos in the Similar order, by hash, in groups
 * @param hashes - The photos, the first to start from
 * @returns Their hashes, in groups
 */
function groups(...hashes: readonly string[]): readonly (readonly string[])[] {
    return similarGroups(similarPath(hashes.map(hash => photo(hash)), colorsOf), (): string | undefined => undefined).map(group => group.photos.map(({ hash }) => hash));
}

describe('the Similar order', () => {
    test('like colours side by side, from the first photo; runs too short for a line of their own go together', () => {
        expect(groups('red', 'water', 'dark-red', 'deep-water')).toEqual([['red', 'dark-red', 'water', 'deep-water']]);
    });

    test('each group of like colours is a group of its own', () => {
        expect(groups('red', 'water', 'dark-red', 'deep-water', 'dotted-red', 'dotted-water').map(group => group.length)).toEqual([3, 3]);
        expect(groups('red', 'water', 'dark-red', 'deep-water', 'dotted-red', 'dotted-water')[0]).toContain('dark-red');
    });

    test('photos without a signature come last, as a group of their own', () => {
        expect(groups('new', 'water', 'red', 'newer', 'deep-water')).toEqual([['water', 'deep-water', 'red'], ['new', 'newer']]);
    });

    test('a larger picture adds up its maps, each quarter where it lies as turned on the wall', () => {
        const turned = photo('turned', { width: 1, height: 1, cells: [{ hash: 'red-left', rotation: 2 }] });
        const flat = photo('flat', { width: 1, height: 1, cells: [{ hash: 'red-right', rotation: 0 }] });
        const wall = photo('wall', { width: 2, height: 1, cells: [{ hash: 'red', rotation: 1 }, { hash: 'water', rotation: 0 }] });

        expect(colorsOf(turned)).toEqual(colorsOf(flat));
        expect(colorsOf(wall)).toEqual(colorsOf(photo('red-left')));
    });

    test('a photo none of whose maps has a signature has no colours', () => {
        expect(colorsOf(photo('unknown'))).toBeUndefined();
        expect(colorsOf(photo('wall', { width: 2, height: 1, cells: [undefined, { hash: 'unknown', rotation: 0 }] }))).toBeUndefined();
    });
});

describe('the photos that look most like one', () => {
    test('the closest colours first, as many as asked for', () => {
        const others = ['water', 'dotted-red', 'red-left', 'dark-red', 'deep-water'];
        const nearest = nearestPhotos(others.map(hash => colorsOf(photo(hash)) ?? { parts: [] }));
        const red = colorsOf(photo('red'));

        expect(red && nearest(red, 2).map(place => others[place])).toEqual(['dark-red', 'dotted-red']);
    });
});