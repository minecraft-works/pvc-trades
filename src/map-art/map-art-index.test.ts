import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { buildMapArtLookup, findMapArt, type MapArtIndex, MapArtIndexSchema } from './map-art-index.js';

const HASH = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

const INDEX: MapArtIndex = {
    v: 1,
    shops: [{
        x: -56, y: 66, z: 55, world: 'overworld',
        items: [
            { type: 'FILLED_MAP', name: 'Sunset', pictures: [HASH, OTHER] },
            { type: 'BUNDLE', name: 'Garden', pictures: [HASH, null] },
            { type: 'FILLED_MAP', name: 'Gone', pictures: [null] },
        ],
    }],
};

function sold(type: string, name: string, overrides: { world?: string; x?: number } = {}): Parameters<typeof findMapArt>[1] {
    return { x: overrides.x ?? -56, y: 66, z: 55, world: overrides.world ?? 'world', resultItem: { type, name } };
}

describe('findMapArt', () => {
    const lookup = buildMapArtLookup(INDEX);

    test('finds a trade\'s pictures by its shop, world, type and name', () => {
        expect(findMapArt(lookup, sold('FILLED_MAP', 'Sunset'))).toEqual({ type: 'FILLED_MAP', pictures: [HASH, OTHER] });
        expect(findMapArt(lookup, sold('BUNDLE', 'Garden'))).toEqual({ type: 'BUNDLE', pictures: [HASH, undefined] });
    });

    test.each([
        ['another shop', sold('FILLED_MAP', 'Sunset', { x: -55 })],
        ['another world', sold('FILLED_MAP', 'Sunset', { world: 'world_nether' })],
        ['another name', sold('FILLED_MAP', 'Sunrise')],
        ['an item without any picture', sold('FILLED_MAP', 'Gone')],
    ])('nothing for %s', (_name, trade) => {
        expect(findMapArt(lookup, trade)).toBeUndefined();
    });
});

test('the example in docs/map-art.md matches the schema', () => {
    const example: unknown = JSON.parse(readFileSync(new URL('../../docs/map-art/example-index.json', import.meta.url), 'utf8'));

    expect(v.safeParse(MapArtIndexSchema, example).issues).toBeUndefined();
});
