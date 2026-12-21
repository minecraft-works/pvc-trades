import { describe, expect, test } from 'vitest';

import { DEFAULT_MAP_LAYERS, galleriesOn, galleryLayer, layerSpots, parseMapLayers, withGalleryLayer } from './map-layers.js';

const shop = { x: 10, y: 64, z: 20, world: 'world' };
const otherShop = { x: -5, y: 70, z: 8, world: 'world_nether' };
const frame = { x: 300, y: 80, z: -40, world: 'overworld' };

describe('parseMapLayers', () => {
    test('keeps stored layers, and fills what an older copy lacks', () => {
        expect(parseMapLayers({ players: false, galleries: { art: { on: true, show: 'placed' } } }))
            .toEqual({ players: false, shops: true, galleries: { art: { on: true, show: 'placed' } } });
    });

    test('falls back to players and shops for anything else', () => {
        expect(parseMapLayers('oops')).toEqual(DEFAULT_MAP_LAYERS);
        expect(parseMapLayers({ galleries: { art: { on: true, show: 'everything' } } })).toEqual(DEFAULT_MAP_LAYERS);
    });
});

describe('gallery layers', () => {
    test('a gallery never chosen is off, and turning it on keeps its choice', () => {
        expect(galleryLayer(DEFAULT_MAP_LAYERS, 'art')).toEqual({ on: false, show: 'all' });
        const placed = withGalleryLayer(DEFAULT_MAP_LAYERS, 'art', { show: 'placed' });
        const on = withGalleryLayer(placed, 'art', { on: true });
        expect(galleryLayer(on, 'art')).toEqual({ on: true, show: 'placed' });
        expect(galleriesOn(on, ['collectables', 'art'])).toEqual([{ id: 'art', show: 'placed' }]);
        expect(galleriesOn(withGalleryLayer(on, 'art', { on: false }), ['collectables', 'art'])).toEqual([]);
    });
});

describe('layerSpots', () => {
    const item = { key: 'egg', trades: [shop, otherShop, shop], places: [frame] };

    test('In shops draws an item once at each shop of the search that trades it', () => {
        expect(layerSpots(item, 'shops').map(spot => spot.key)).toEqual(['egg@shop:10,64,20,overworld', 'egg@shop:-5,70,8,the_nether']);
    });

    test('Placed draws it where it was placed, All at both', () => {
        expect(layerSpots(item, 'placed')).toEqual([{ ...frame, key: 'egg@placed:300,80,-40,overworld' }]);
        expect(layerSpots(item, 'all')).toHaveLength(3);
    });
});
