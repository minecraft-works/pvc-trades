import { describe, expect, test } from 'vitest';

import { isAtPlace, placeOf, readMapViewEntry } from './map-view-entry.js';

const shop = { x: 1, y: 64, z: -2, world: 'world' };
const look = { worldId: 'overworld', x: 10, z: -20, zoom: 1.5 };

describe('readMapViewEntry', () => {
    test('reads the selected shop, the look and the spread group', () => {
        expect(readMapViewEntry({ viewBack: 'trades', spread: [shop, { x: 'bad' }], shop, look })).toEqual({ shop, look, spread: [shop] });
    });

    test('says nothing for an entry without them, or with broken ones', () => {
        const nothing = { shop: undefined, look: undefined, spread: [] };
        expect(readMapViewEntry(undefined)).toEqual(nothing);
        expect(readMapViewEntry({ shop: { x: 1 }, look: { ...look, zoom: Number.NaN }, spread: 'all' })).toEqual(nothing);
    });
});

describe('places', () => {
    test('a shop is at its own block and world only, and its place drops the rest', () => {
        const named = { ...shop, shopName: 'Gallery' };
        expect(isAtPlace(named, shop)).toBe(true);
        expect(isAtPlace(named, { ...shop, y: 65 })).toBe(false);
        expect(placeOf(named)).toEqual(shop);
    });
});
