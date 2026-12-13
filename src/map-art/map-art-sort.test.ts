import { describe, expect, test } from 'vitest';

import { MAP_PICTURE_BYTES } from '../contracts/map-colors.js';
import type { GalleryPicture } from './map-art-index.js';
import { computeMapSignature } from './map-art-signature.js';
import { groupPictures, handGroupOf, parseSort, sortPictures } from './map-art-sort.js';

const DAY = 86_400;

/**
 * A picture for the tests
 * @param hash - Its hash
 * @param fields - What differs from a single map found and sent on day 10
 * @returns The picture
 */
function picture(hash: string, fields: Partial<GalleryPicture> = {}): GalleryPicture {
    return { hash, name: hash, places: [], at: 10 * DAY, first: 10 * DAY, sales: [], ...fields };
}

const order = (pictures: readonly GalleryPicture[]): readonly string[] => pictures.map(each => each.hash);

describe('the Map Art page\'s orders', () => {
    const old = picture('old', { name: 'Zebra', first: 1 * DAY, at: 12 * DAY });
    const recent = picture('recent', { name: 'apple', first: 9 * DAY, places: [{ x: 0, y: 64, z: 0, world: 'overworld', at: 20 * DAY }] });
    const wall = picture('wall', { name: '', first: 5 * DAY, piece: { width: 2, height: 2, cells: [{ hash: 'a', rotation: 0 }, { hash: 'b', rotation: 0 }, undefined, { hash: 'c', rotation: 0 }] } });
    const pictures = [wall, old, recent];

    test('newest found first, and first found first', () => {
        expect(order(sortPictures(pictures, 'newest'))).toEqual(['recent', 'wall', 'old']);
        expect(order(sortPictures(pictures, 'first-seen'))).toEqual(['old', 'wall', 'recent']);
    });

    test('by name, whatever its case, unnamed last', () => {
        expect(order(sortPictures(pictures, 'name'))).toEqual(['recent', 'old', 'wall']);
        expect(order(sortPictures([picture('Map 10'), picture('Map 9')], 'name'))).toEqual(['Map 9', 'Map 10']);
    });

    test('last seen in a frame, or else last sent', () => {
        expect(order(sortPictures(pictures, 'last-seen'))).toEqual(['recent', 'old', 'wall']);
    });

    test('by size: the most maps first, ties by name', () => {
        expect(order(sortPictures(pictures, 'size'))).toEqual(['wall', 'recent', 'old']);
    });

    test('similar: by colour once the signatures are in, newest first until then', () => {
        const red = computeMapSignature(new Uint8Array(MAP_PICTURE_BYTES).fill(18));
        const water = computeMapSignature(new Uint8Array(MAP_PICTURE_BYTES).fill(50));
        const signatures = new Map([['old', red], ['recent', water], ['a', red]]);

        expect(order(sortPictures(pictures, 'similar'))).toEqual(order(sortPictures(pictures, 'newest')));
        expect(order(sortPictures(pictures, 'similar', signatures))).toEqual(['recent', 'wall', 'old']);
        expect(parseSort('similar')).toBe('similar');
    });

    test('in one group but by Similar, and none for no pictures', () => {
        expect(groupPictures(pictures, 'name').map(group => order(group.photos))).toEqual([['recent', 'old', 'wall']]);
        expect(groupPictures([], 'name')).toEqual([]);
    });

    test('a photo is in the group made by hand most of its maps are in', () => {
        const groups = new Map([['a', 'g1'], ['b', 'g2'], ['c', 'g2']]);

        expect(handGroupOf(wall, groups)).toBe('g2');
        expect(handGroupOf(old, groups)).toBeUndefined();
        expect(handGroupOf(picture('a'), groups)).toBe('g1');
    });

    test('a stored order is read back; anything else is newest', () => {
        expect(parseSort('size')).toBe('size');
        expect(parseSort('largest')).toBe('newest');
        expect(parseSort(null)).toBe('newest');
    });
});
