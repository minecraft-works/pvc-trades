import { describe, expect, test } from 'vitest';

import { MAP_PICTURE_BYTES } from '../contracts/map-colors.js';
import type { GalleryPicture } from './map-art-index.js';
import { computeMapSignature } from './map-art-signature.js';
import { groupPictures, handGroupOf, largestFirst, newestFirst } from './map-art-sort.js';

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

describe('the Map Art view\'s order', () => {
    const old = picture('old', { name: 'Zebra', first: 1 * DAY, at: 12 * DAY });
    const recent = picture('recent', { name: 'apple', first: 9 * DAY });
    const wall = picture('wall', { name: '', first: 5 * DAY, piece: { width: 2, height: 2, cells: [{ hash: 'a', rotation: 0 }, { hash: 'b', rotation: 0 }, undefined, { hash: 'c', rotation: 0 }] } });
    const pictures = [wall, old, recent];

    test('newest found first; ties by name, unnamed last', () => {
        expect(order(newestFirst(pictures))).toEqual(['recent', 'wall', 'old']);
        expect(order(newestFirst([picture('Map 10'), picture('Map 9'), picture('', { hash: 'x' })]))).toEqual(['Map 9', 'Map 10', 'x']);
    });

    test('largest first: grid area, then filled map count, then newest added', () => {
        const fullWall = picture('full', { first: 2 * DAY, piece: { width: 2, height: 2, cells: [{ hash: 'a', rotation: 0 }, { hash: 'b', rotation: 0 }, { hash: 'c', rotation: 0 }, { hash: 'd', rotation: 0 }] } });
        const huge = picture('huge', { first: 1 * DAY, piece: { width: 3, height: 2, cells: Array.from({ length: 6 }, (_u, index) => ({ hash: `h${String(index)}`, rotation: 0 })) } });

        expect(order(largestFirst([old, wall, recent, fullWall, huge]))).toEqual(['huge', 'full', 'wall', 'recent', 'old']);
    });

    test('by colour once the signatures are in, in groups; last added and size are flat', () => {
        const red = computeMapSignature(new Uint8Array(MAP_PICTURE_BYTES).fill(18));
        const water = computeMapSignature(new Uint8Array(MAP_PICTURE_BYTES).fill(50));
        const signatures = new Map([['old', red], ['recent', water], ['a', red]]);

        expect(groupPictures(pictures).map(group => order(group.photos))).toEqual([['recent', 'wall', 'old']]);
        expect(groupPictures(pictures, { signatures }).flatMap(group => order(group.photos))).toEqual(['recent', 'wall', 'old']);
        expect(groupPictures(pictures, { sort: 'newest', signatures }).map(group => order(group.photos))).toEqual([['recent', 'wall', 'old']]);
        expect(groupPictures(pictures, { sort: 'size', signatures }).map(group => order(group.photos))).toEqual([['wall', 'recent', 'old']]);
        expect(groupPictures([])).toEqual([]);
    });

    test('a photo is in the group made by hand most of its maps are in', () => {
        const groups = new Map([['a', 'g1'], ['b', 'g2'], ['c', 'g2']]);

        expect(handGroupOf(wall, groups)).toBe('g2');
        expect(handGroupOf(old, groups)).toBeUndefined();
        expect(handGroupOf(picture('a'), groups)).toBe('g1');
    });
});