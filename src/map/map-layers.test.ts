import { describe, expect, test } from 'vitest';

import { DEFAULT_MAP_LAYERS, galleriesOn, galleryLayer, parseMapLayers, withGalleryLayer } from './map-layers.js';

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
