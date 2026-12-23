import { describe, expect, test } from 'vitest';

import { MAP_PICTURE_BYTES } from '../contracts/map-colors.js';
import { differenceMask, pixelDifference, twinPairs,TWINS } from './map-art-twins.js';

const GRASS = 4 + 2;
const WATER = 4 * 12 + 2;

/**
 * A map of grass with some pixels of water
 * @param water - How many pixels, from the first
 * @returns Its indices
 */
function grass(water = 0): Uint8Array {
    return Uint8Array.from({ length: MAP_PICTURE_BYTES }, (_unused, pixel) => (pixel < water ? WATER : GRASS));
}

describe('near copies of map art', () => {
    test('counts the pixels two maps differ in; one only shaded otherwise counts a quarter, transparent ones are alike', () => {
        const clear = new Uint8Array(MAP_PICTURE_BYTES);
        const otherClear = new Uint8Array(MAP_PICTURE_BYTES).fill(3);
        const shadedAgain = Uint8Array.from(grass(10), (index, pixel) => (pixel < 8 ? index - 1 : index));

        expect(pixelDifference(grass(), grass(10))).toBe(10);
        expect(pixelDifference(grass(10), shadedAgain)).toBe(2);
        expect(pixelDifference(clear, otherClear)).toBe(0);
        expect(pixelDifference(clear, grass())).toBe(MAP_PICTURE_BYTES);
    });

    test('keeps the pairs up to the limit, each once, the lower hash first', () => {
        const map = { hash: 'b', indices: grass() };
        const others = [
            { hash: 'a', indices: grass(5) },
            { hash: 'c', indices: grass(TWINS.MAX_PIXELS) },
            { hash: 'd', indices: grass(TWINS.MAX_PIXELS + 1) },
            { hash: 'a', indices: grass(5) },
            map,
        ];

        expect(twinPairs(map, others)).toEqual([['a', 'b', 5], ['b', 'c', TWINS.MAX_PIXELS]]);
    });

    test('marks where a map looks different from any of the others, in any shade', () => {
        const mask = differenceMask(grass(), [grass(2), grass(4), Uint8Array.from(grass(), (index, pixel) => (pixel === 5 ? index - 1 : index))]);

        expect(mask.subarray(0, 7)).toEqual(Uint8Array.of(1, 1, 1, 1, 0, 1, 0));
        expect(mask.reduce((sum, bit) => sum + bit, 0)).toBe(5);
    });
});
