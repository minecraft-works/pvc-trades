import { describe, expect, test } from 'vitest';

import { DEFAULT_MAP_LAYERS, galleriesOn, galleryLayer, parseMapLayers, shopLayersOff, shopsOfLayers, withGalleryLayer } from './map-layers.js';

describe('parseMapLayers', () => {
    test('keeps stored layers, and fills what an older copy lacks', () => {
        expect(parseMapLayers({ players: false, galleries: { art: { on: true, show: 'placed' } } }))
            .toEqual({ viewMode: 'single', players: false, shops: true, adminShops: true, bookmarks: true, galleries: { art: { on: true, show: 'placed' } } });
        expect(parseMapLayers({ viewMode: 'double' }).viewMode).toBe('double');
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

describe('shop layers', () => {
    const player = { shopOwner: 'PlayerOne' };
    const admin = { shopOwner: 'Server Admins' };
    const shops = [player, admin];

    test('the players\' shops and the admin shops show apart', () => {
        expect(shopsOfLayers(shops, DEFAULT_MAP_LAYERS)).toEqual([player, admin]);
        expect(shopsOfLayers(shops, { ...DEFAULT_MAP_LAYERS, shops: false })).toEqual([admin]);
        expect(shopsOfLayers(shops, { ...DEFAULT_MAP_LAYERS, adminShops: false })).toEqual([player]);
    });

    test('no shop shows only with both off', () => {
        expect(shopLayersOff({ ...DEFAULT_MAP_LAYERS, shops: false })).toBe(false);
        expect(shopLayersOff({ ...DEFAULT_MAP_LAYERS, shops: false, adminShops: false })).toBe(true);
    });
});
