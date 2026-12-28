import { describe, expect, test } from 'vitest';

import { firstPhotos, similarGroups } from './map-art-grouping.js';
import type { PhotoColors, SimilarPath } from './map-art-similarity.js';

const WATER = 4 * 12 + 2;
const FIRE = 4 * 4 + 2;
const SNOW = 4 * 8 + 2;
const OBSIDIAN = 4 * 29 + 3;
const GRASS = 4 * 1 + 2;
const YELLOW = 4 * 18 + 2;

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
 * Colours of two equally weighted indices
 * @param first - First colour index
 * @param second - Second colour index
 * @returns A photo's colours, split 50/50
 */
function splitColors(first: number, second: number): PhotoColors {
    const root = Math.SQRT1_2;
    const part = { indices: Uint8Array.of(first, second), roots: Float32Array.of(root, root) };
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
    test('cut where the order jumps far, ordered by their first eigenvector in colour space; unsigned last', () => {
        const groups = similarGroups(path, none);

        // Fire (lighter) first, then the two water groups together, then unsigned last
        expect(names(groups)).toEqual([['f1', 'f2', 'f3'], ['w1', 'w2', 'w3'], ['s1', 's2', 's3'], ['new']]);
        expect(groups.map(group => group.colors)).toEqual([[FIRE], [WATER], [WATER], []]);
        expect(groups.every(group => group.id === undefined)).toBe(true);
    });

    test('orders colour groups deterministically by perceptual distance regardless of input order', () => {
        const orderA = line([
            ['d1', 0, OBSIDIAN], ['d2', 1, OBSIDIAN], ['d3', 2, OBSIDIAN],
            ['l1', 10, SNOW], ['l2', 11, SNOW], ['l3', 12, SNOW],
            ['m1', 20, FIRE], ['m2', 21, FIRE], ['m3', 22, FIRE],
            ['w1', 30, WATER], ['w2', 31, WATER], ['w3', 32, WATER],
        ]);
        const orderB = line([
            ['w1', 0, WATER], ['w2', 1, WATER], ['w3', 2, WATER],
            ['m1', 10, FIRE], ['m2', 11, FIRE], ['m3', 12, FIRE],
            ['l1', 20, SNOW], ['l2', 21, SNOW], ['l3', 22, SNOW],
            ['d1', 30, OBSIDIAN], ['d2', 31, OBSIDIAN], ['d3', 32, OBSIDIAN],
        ]);

        // Starts at the lightest anchor (SNOW), keeps neutrals together (SNOW → OBSIDIAN), then saturated colours
        const expected = [
            ['l1', 'l2', 'l3'],
            ['d1', 'd2', 'd3'],
            ['m1', 'm2', 'm3'],
            ['w1', 'w2', 'w3'],
        ];
        expect(names(similarGroups(orderA, none))).toEqual(expected);
        expect(names(similarGroups(orderB, none))).toEqual(expected);
    });

    test('a group made by hand takes its photos out and is ordered by its colours', () => {
        const hand = new Map([['s1', 'pond'], ['w2', 'pond'], ['new', 'pond']]);

        const groups = similarGroups(path, photo => hand.get(photo));

        expect(names(groups)).toEqual([['w1', 'w3', 'f1', 'f2', 'f3', 's2', 's3'], ['w2', 's1', 'new']]);
        expect(groups[1]).toMatchObject({ id: 'pond', colors: [WATER] });
    });

    test('keeps similar groups adjacent without wedging orthogonal hues or black-and-white between them', () => {
        const photos = [
            'a1', 'a2', 'a3',
            'bw1', 'bw2', 'bw3',
            'b1', 'b2', 'b3',
            'y1', 'y2', 'y3',
        ];
        const positions = [0, 1, 2, 10, 11, 12, 20, 21, 22, 30, 31, 32];
        const colors: readonly PhotoColors[] = [
            ...Array.from({ length: 3 }, () => splitColors(GRASS, WATER)),
            ...Array.from({ length: 3 }, () => splitColors(SNOW, OBSIDIAN)),
            ...Array.from({ length: 3 }, () => splitColors(WATER, GRASS)),
            ...Array.from({ length: 3 }, () => splitColors(YELLOW, OBSIDIAN)),
        ];
        const mixedPath: SimilarPath<string> = {
            photos,
            colors,
            signed: photos.length,
            distance: (a, b) => Math.abs((positions[a] ?? 0) - (positions[b] ?? 0)),
        };

        const groups = similarGroups(mixedPath, none);
        const firsts = groups.map(group => group.photos[0]);
        // The two green+blue aerial groups stay directly adjacent, never split by B&W or yellow+black
        expect(Math.abs(firsts.indexOf('a1') - firsts.indexOf('b1'))).toBe(1);
    });

    test('identical-colour groups keep their path order without NaN scores', () => {
        const same = line([
            ['a1', 0, WATER], ['a2', 1, WATER], ['a3', 2, WATER],
            ['b1', 10, WATER], ['b2', 11, WATER], ['b3', 12, WATER],
        ]);

        expect(names(similarGroups(same, none))).toEqual([['a1', 'a2', 'a3'], ['b1', 'b2', 'b3']]);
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