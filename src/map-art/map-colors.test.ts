import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

import { describe, expect, test } from 'vitest';

import { inflateMapPicture, isMapPicture, MAP_COLOR_COUNT, MAP_PICTURE_BYTES, mapColor, mapPictureHash, mapPictureRgba } from './map-colors.js';

const EXAMPLE = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-map-art.json', import.meta.url), 'utf8')) as { map: { colors: string } };
const EXAMPLE_HASH = 'ed5e7a45bbc6c29b347d378dbef18583daada6d07991abdb5ba81a1ef6617ed7';

function picture(fill: number): Uint8Array<ArrayBuffer> {
    return new Uint8Array(MAP_PICTURE_BYTES).fill(fill);
}

describe('mapColor', () => {
    test.each([
        ['grass, normal shade', 1 * 4 + 1, [109, 153, 48, 255]],
        ['water, brightest shade', 12 * 4 + 2, [64, 64, 255, 255]],
        ['snow, darkest shade', 8 * 4 + 3, [135, 135, 135, 255]],
        ['glow lichen, the last colour', 61 * 4, [89, 117, 105, 255]],
    ])('%s', (_name, index, rgba) => {
        expect(mapColor(index)).toEqual(rgba);
    });

    test('base colour 0 and indices past the palette are transparent', () => {
        expect(mapColor(3)).toEqual([0, 0, 0, 0]);
        expect(mapColor(MAP_COLOR_COUNT)).toEqual([0, 0, 0, 0]);
    });

    test('fills a canvas row by row', () => {
        const indices = picture(0);
        indices[1] = 12 * 4 + 2;

        const rgba = mapPictureRgba(indices);

        expect([...rgba.subarray(0, 8)]).toEqual([0, 0, 0, 0, 64, 64, 255, 255]);
    });
});

describe('isMapPicture', () => {
    test.each([
        ['a picture', picture(12 * 4 + 1), true],
        ['all transparent', picture(2), false],
        ['an index the game lacks', picture(MAP_COLOR_COUNT), false],
        ['too short', new Uint8Array(100).fill(5), false],
    ])('%s', (_name, indices, expected) => {
        expect(isMapPicture(indices)).toBe(expected);
    });
});

describe('inflateMapPicture', () => {
    test('reads the example of the protocol, which hashes as docs/map-art says', async () => {
        const indices = await inflateMapPicture(Uint8Array.from(atob(EXAMPLE.map.colors), char => char.codePointAt(0) ?? 0));

        expect(indices && isMapPicture(indices)).toBe(true);
        expect(indices && await mapPictureHash(indices)).toBe(EXAMPLE_HASH);
    });

    test('stops at more than a picture, and refuses what is not deflate', async () => {
        expect(await inflateMapPicture(new Uint8Array(deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES + 1))))).toBeUndefined();
        expect(await inflateMapPicture(new Uint8Array([0xFF, 0xFF, 0xFF, 0xFF]))).toBeUndefined();
    });
});
