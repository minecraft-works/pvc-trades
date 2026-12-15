import { describe, expect, test } from 'vitest';

import { MAP_PICTURE_BYTES, MAP_SIZE, mapColor } from '../contracts/map-colors.js';
import { computeMapSignature, decodeMapSignature, encodeMapSignature } from './map-art-signature.js';

const WATER = 4 * 12 + 2;
const WHITE = 4 * 8 + 2;
const RED = 4 * 4 + 2;
const DARK = 4 * 29 + 2;

/**
 * A picture drawn pixel by pixel
 * @param colour - Colour index at a pixel
 * @returns The indices
 */
function picture(colour: (x: number, y: number) => number): Uint8Array {
    return Uint8Array.from({ length: MAP_PICTURE_BYTES }, (_unused, pixel) => colour(pixel % MAP_SIZE, Math.floor(pixel / MAP_SIZE)));
}

describe('a map art picture\'s colour signature', () => {
    test('one colour: all of it, in the blurred picture and every quarter', () => {
        const signature = computeMapSignature(picture(() => WATER));

        expect(signature.blurred).toEqual([{ index: WATER, share: 255 }]);
        expect(signature.quarters).toEqual([0, 1, 2, 3].map(() => [{ index: WATER, share: 255 }]));
    });

    test('dithering counts as the colour it shows: black and white pixels blur to grey', () => {
        const signature = computeMapSignature(picture((x, y) => ((x + y) % 2 === 0 ? WHITE : DARK)));
        const [grey] = signature.blurred;
        const [red, green, blue] = mapColor(grey?.index ?? 0);

        expect(signature.blurred).toHaveLength(1);
        expect(grey?.index).not.toBe(WHITE);
        expect(grey?.index).not.toBe(DARK);
        expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThan(30);
        expect(red).toBeGreaterThan(60);
        expect(red).toBeLessThan(200);
        // The quarters keep the pixels' own colours, half each
        expect(signature.quarters[0]).toEqual([{ index: WHITE, share: 128 }, { index: DARK, share: 128 }]);
    });

    test('each quarter has its own colours: red on the left, water on the right', () => {
        const { quarters } = computeMapSignature(picture(x => (x < MAP_SIZE / 2 ? RED : WATER)));

        expect(quarters.map(colors => colors.map(({ index }) => index))).toEqual([[RED], [WATER], [RED], [WATER]]);
    });

    test('a transparent picture has no colours', () => {
        expect(computeMapSignature(picture(() => 0))).toEqual({ blurred: [], quarters: [[], [], [], []] });
    });

    test('reads back what it writes, and nothing else', () => {
        const signature = computeMapSignature(picture(x => (x < 40 ? RED : WATER)));

        expect(decodeMapSignature(encodeMapSignature(signature))).toEqual(signature);
        expect(decodeMapSignature(encodeMapSignature({ blurred: [], quarters: [[], [], [], []] }))).toEqual({ blurred: [], quarters: [[], [], [], []] });
        expect(decodeMapSignature('')).toBeUndefined();
        expect(decodeMapSignature('not base64!')).toBeUndefined();
        expect(decodeMapSignature(btoa(String.fromCodePoint(1, 2, 255, 0, 0, 0, 0)))).toBeUndefined();
        expect(decodeMapSignature(`${encodeMapSignature(signature)}AA==`)).toBeUndefined();
    });
});
