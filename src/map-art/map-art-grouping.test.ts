import { describe, expect, test } from 'vitest';

import { firstPhotos, similarGroups } from './map-art-grouping.js';
import type { PhotoColors, SimilarPath } from './map-art-similarity.js';

const WATER = 4 * 12 + 2;
const FIRE = 4 * 4 + 2;

/**
 * Colours of one index
 * @param index - The colour
 * @returns A photo's colours, all that colour
 */
function plainColors(index: number): PhotoColors {
    const part = { indices: Uint8Array.of(index), roots: Float32Array.of(1) };
    return { parts: [part, part, part, part, part] };
}

/**
 * An order of photos on a line: each step as long as the gap between their positions
 * @param photos - The photos with colours, in order, and where each lies
 * @param unsigned - Photos without colours, after them
 * @returns The order
 */
function line(photos: readonly (readonly [string, number, number])[], unsigned: readonly string[] = []): SimilarPath<string> {
    return {
        photos: [...photos.map(([name]) => name), ...unsigned],
        signed: photos.length,
        colors: [...photos.map(photo => plainColors(photo[2])), ...unsigned.map((): PhotoColors | undefined => undefined)],
        distance: (a, b) => Math.abs((photos[a]?.[1] ?? 0) - (photos[b]?.[1] ?? 0)),
    };
}

/** Three photos of water close together, a jump, three of fire, a jump, three of water again */
const path = line([
    ['w1', 0, WATER], ['w2', 1, WATER], ['w3', 2, WATER],
    ['f1', 10, FIRE], ['f2', 11, FIRE], ['f3', 12, FIRE],
    ['s1', 20, WATER], ['s2', 21, WATER], ['s3', 22, WATER],
], ['new']);

/**
 * No photo is in a group made by hand
 * @returns No group
 */
const none = (): string | undefined => undefined;

const names = (groups: ReturnType<typeof similarGroups<string>>): readonly (readonly string[])[] => groups.map(group => group.photos);

describe('the groups of the Similar order', () => {
    test('cut where the order jumps far, with their main colours; photos not signed yet last', () => {
        const groups = similarGroups(path, none);

        expect(names(groups)).toEqual([['w1', 'w2', 'w3'], ['f1', 'f2', 'f3'], ['s1', 's2', 's3'], ['new']]);
        expect(groups.map(group => group.colors)).toEqual([[WATER], [FIRE], [WATER], []]);
        expect(groups.every(group => group.id === undefined)).toBe(true);
    });

    test('a group made by hand takes its photos out, and stands where its first photo would be', () => {
        const hand = new Map([['s1', 'pond'], ['w2', 'pond'], ['new', 'pond']]);

        const groups = similarGroups(path, photo => hand.get(photo));

        expect(names(groups)).toEqual([['w1', 'w3', 'f1', 'f2', 'f3', 's2', 's3'], ['w2', 's1', 'new']]);
        expect(groups[1]).toMatchObject({ id: 'pond', colors: [WATER] });
    });

    test('no photos, no groups', () => {
        expect(similarGroups(line([]), none)).toEqual([]);
    });
});

describe('firstPhotos', () => {
    const groups = [{ photos: ['a', 'b', 'c'], colors: [1] }, { id: 'hand', photos: ['d', 'e'], colors: [2] }, { photos: ['f'], colors: [3] }];

    test('takes whole groups, then cuts the last one short, keeping its id and colours', () => {
        expect(firstPhotos(groups, 4)).toEqual([groups[0], { id: 'hand', photos: ['d'], colors: [2] }]);
        expect(firstPhotos(groups, 5)).toEqual(groups.slice(0, 2));
    });

    test('gives every group when there are fewer photos than asked, and none for none', () => {
        expect(firstPhotos(groups, 100)).toEqual(groups);
        expect(firstPhotos(groups, 0)).toEqual([]);
    });
});