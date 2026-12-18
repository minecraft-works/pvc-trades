import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { type MapArtIndex, MapArtIndexSchema } from '../contracts/map-art-index.js';
import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { buildGallery, buildMapArtLookup, describeDay, describePlace, describeSales, findMapArt, findPiece, salesSearch } from './map-art-index.js';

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
    gallery: [],
    pieces: [],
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

describe('bundles nobody sent pictures of', () => {
    const CAT = 'c'.repeat(64);
    const TAIL = 'd'.repeat(64);
    const near = { x: -50, y: 70, z: 60, world: 'overworld', at: 1 };
    const index: MapArtIndex = {
        v: 1,
        shops: [{ x: -56, y: 66, z: 55, world: 'overworld', items: [
            { type: 'BUNDLE', name: 'Shown', pictures: [null, null, null] },
            { type: 'RED_BUNDLE', name: 'Long Cat', pictures: [null, null] },
        ] }],
        gallery: [
            { hash: OTHER, name: 'long  cat', places: [near], at: 1 },
            { hash: HASH, name: 'Far Away', places: [{ ...near, x: -30 }], at: 1 },
            { hash: HASH, name: 'Nether', places: [{ ...near, world: 'the_nether' }], at: 1 },
        ],
        pieces: [{ key: 'e'.repeat(64), name: 'Long Cat', seen: near, places: [], at: 1, width: 2, height: 1, cells: [[CAT, 0], [TAIL, 1]] }],
    };
    const lookup = buildMapArtLookup(index);

    test('a bundle a trade window showed has empty slots', () => {
        expect(findMapArt(lookup, sold('BUNDLE', 'Shown'))).toEqual({ type: 'BUNDLE', pictures: [undefined, undefined, undefined] });
    });

    test('takes the pictures of its name that hang within 16 blocks of its shop', () => {
        expect(findMapArt(lookup, sold('RED_BUNDLE', 'Long Cat'))).toEqual({ type: 'RED_BUNDLE', pictures: [OTHER, CAT, TAIL], byName: true });
        expect(findMapArt(lookup, sold('BUNDLE', 'long cat'))).toEqual({ type: 'BUNDLE', pictures: [OTHER, CAT, TAIL], byName: true });
    });

    test.each([
        ['a picture farther away', sold('BUNDLE', 'Far Away')],
        ['a picture in another world', sold('BUNDLE', 'Nether')],
        ['a filled map', sold('FILLED_MAP', 'Long Cat')],
        ['a bundle without a name', sold('BUNDLE', '')],
    ])('never by name for %s', (_name, trade) => {
        expect(findMapArt(lookup, trade)).toBeUndefined();
    });
});

function shop(resultItem: { type: string; name: string }, overrides: Partial<Trade> = {}): Trade {
    return { ...createTrade(1, 2, 'Sunset', 3), x: -56, y: 66, z: 55, world: 'world', resultItem: { ...resultItem, amount: 1 }, ...overrides };
}

describe('buildGallery', () => {

    test('lists every picture with every trade that sells it, those in stock first', () => {
        const index: MapArtIndex = { ...INDEX, gallery: [
            { hash: OTHER, name: 'Sunset', places: [], at: 2 },
            { hash: 'c'.repeat(64), name: 'Chess', seen: { x: 812, y: 70, z: -1204, world: 'overworld' }, places: [], at: 1 },
        ] };
        const soldOut = shop({ type: 'FILLED_MAP', name: 'Sunset' }, { stock: 0 });
        const inStock = shop({ type: 'FILLED_MAP', name: 'Sunset' });

        const gallery = buildGallery(index, [soldOut, inStock]);

        expect(gallery.map(picture => [picture.name, picture.sales])).toEqual([['Sunset', [inStock, soldOut]], ['Chess', []]]);
    });

    test('keeps the item frames a picture hangs in, and an index from before them has none', () => {
        const place = { x: 13, y: 79, z: -96, world: 'the_nether', at: 5 };
        const parsed = v.safeParse(MapArtIndexSchema, { v: 1, shops: [], gallery: [
            { hash: HASH, name: 'Framed', places: [place], at: 2 },
            { hash: OTHER, name: 'Old', at: 1 },
        ] });

        expect(parsed.success && buildGallery(parsed.output, []).map(picture => picture.places)).toEqual([[place], []]);
    });

    test('an index from before the gallery has none', () => {
        const parsed = v.safeParse(MapArtIndexSchema, { v: 1, shops: [] });

        expect(parsed.success && buildGallery(parsed.output, [])).toEqual([]);
    });
});

describe('the page\'s words', () => {
    test.each([
        [{ x: 812, y: 70, z: -1204, world: 'overworld' }, '812, 70, \u22121204'],
        [{ x: 10, y: 64, z: 3, world: 'the_nether' }, '10, 64, 3 in the Nether'],
        [{ x: 0, y: 64, z: 0, world: 'world_the_end' }, '0, 64, 0 in the End'],
    ])('a place: %o', (place, text) => {
        expect(describePlace(place)).toBe(text);
    });

    const NOW = Date.UTC(2026, 11, 11, 13, 30) / 1000;
    const dayOf = (year: number, month: number, date: number): number => Date.UTC(year, month, date) / 1000;

    test.each([
        [dayOf(2026, 11, 11), 'today'],
        [dayOf(2026, 11, 10), 'yesterday'],
        [dayOf(2026, 11, 9), '9 Dec'],
        [dayOf(2026, 0, 1), '1 Jan'],
        [dayOf(2025, 11, 31), '31 Dec 2025'],
    ])('the day %i is %s', (at, text) => {
        expect(describeDay(at, NOW)).toBe(text);
    });
});

describe('larger pictures', () => {
    const KEY = 'd'.repeat(64);
    const CHESS = 'c'.repeat(64);
    const index: MapArtIndex = {
        ...INDEX,
        gallery: [
            { hash: CHESS, name: 'Chess', places: [], at: 30 },
            { hash: HASH, name: 'Sunset', places: [], at: 20 },
            { hash: OTHER, name: 'Lone', places: [], at: 5 },
        ],
        pieces: [{ key: KEY, name: 'Wall', places: [], at: 10, width: 2, height: 1, cells: [[HASH, 0], [CHESS, 1]] }],
    };

    test('a piece is one gallery entry in its place by time, and its maps are not listed alone', () => {
        const gallery = buildGallery(index, [shop({ type: 'FILLED_MAP', name: 'Sunset' })]);

        expect(gallery.map(picture => picture.name)).toEqual(['Wall', 'Lone']);
        expect(gallery[0]?.piece).toEqual({ width: 2, height: 1, cells: [{ hash: HASH, rotation: 0 }, { hash: CHESS, rotation: 1 }] });
        expect(gallery[0]?.sales).toHaveLength(1);
    });

    test('finds the piece a map is part of', () => {
        expect(findPiece(index, [CHESS])?.hash).toBe(KEY);
        expect(findPiece(index, [OTHER, undefined])).toBeUndefined();
    });

    test('a piece that is part of a bigger one (a wall\'s column) is left out; of two with the same maps the newest stays', () => {
        const D = 'f'.repeat(64);
        const wall: MapArtIndex = {
            ...index,
            gallery: [],
            pieces: [
                { key: '1'.repeat(64), name: 'Column', places: [], at: 30, width: 1, height: 2, cells: [[HASH, 0], [CHESS, 0]] },
                { key: '2'.repeat(64), name: 'Wall', places: [], at: 20, width: 2, height: 2, cells: [[HASH, 0], [OTHER, 0], [CHESS, 0], [D, 0]] },
                { key: '3'.repeat(64), name: 'Wall again', places: [], at: 10, width: 2, height: 2, cells: [[OTHER, 0], [HASH, 0], [D, 0], [CHESS, 0]] },
            ],
        };

        expect(buildGallery(wall, []).map(picture => picture.name)).toEqual(['Wall']);
    });

    test('refuses a piece whose cells don\'t fill its grid', () => {
        expect(v.safeParse(MapArtIndexSchema, { ...index, pieces: [{ ...index.pieces[0], width: 3 }] }).success).toBe(false);
    });
});

function at(trade: Trade, shopOwner: string, shopName: string): Trade {
    return { ...trade, shopOwner, shopName };
}

describe('salesSearch', () => {
    test('takes the name most of its shops sell it under, in no one shop when there are several', () => {
        const sales = [at(createTrade(1, 5, 'Sunset', 1), 'Ann', 'Gallery'), at(createTrade(1, 4, 'Dusk', 1), 'Bob', 'Maps'), at(createTrade(1, 3, 'Dusk', 1), 'Bob', 'Maps')];
        expect(salesSearch({ sales })).toEqual({ name: 'Dusk', shop: undefined });
    });

    test('searches in its shop when all its trades are there', () => {
        const sales = [at(createTrade(1, 5, 'Purple Bundle', 1), 'Ann', 'Gallery'), at(createTrade(2, 9, 'Purple Bundle', 1), 'ann', 'Gallery')];
        expect(salesSearch({ sales })).toEqual({ name: 'Purple Bundle', shop: { owner: 'Ann', shop: 'Gallery' } });
    });

    test('has none for a picture nobody sells', () => {
        expect(salesSearch({ sales: [] })).toBeUndefined();
    });
});

describe('describeSales', () => {
    test('counts the trades in words', () => {
        expect(describeSales({ sales: [createTrade(1, 5, 'Sunset', 1)] })).toBe('1 trade');
        expect(describeSales({ sales: [createTrade(1, 5, 'Sunset', 1), createTrade(1, 4, 'Sunset', 0)] })).toBe('2 trades');
    });
});
