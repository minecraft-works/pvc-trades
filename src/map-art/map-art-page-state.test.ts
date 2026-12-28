import { describe, expect, test } from 'vitest';

import { EMPTY_SCOPE } from '../search/scope.js';
import { createTrade } from '../test-fixtures.js';
import type { GallerySearch } from '../views/gallery-filter.js';
import type { GalleryPicture } from './map-art-index.js';
import { parseCardSize, parseSort, photosOf, showPhotos, startPageState } from './map-art-page-state.js';

const DAY = 86_400;

/**
 * A picture for the tests
 * @param hash - Its hash
 * @param fields - What differs from a single map found and sent on day 10, not for sale
 * @returns The picture
 */
function picture(hash: string, fields: Partial<GalleryPicture> = {}): GalleryPicture {
    return { hash, name: hash, places: [], at: 10 * DAY, first: 10 * DAY, sales: [], ...fields };
}

const hashes = (pictures: readonly GalleryPicture[]): readonly string[] => pictures.map(each => each.hash);

describe('the Map Art page\'s state', () => {
    test('a stored photo size is read back, anything else is large', () => {
        expect(parseCardSize('small')).toBe('small');
        expect(parseCardSize('medium')).toBe('medium');
        expect(parseCardSize('huge')).toBe('large');
        expect(parseCardSize(null)).toBe('large');
    });

    test('a stored sort order is read back, anything else is colour', () => {
        expect(parseSort('color')).toBe('color');
        expect(parseSort('newest')).toBe('newest');
        expect(parseSort('size')).toBe('size');
        expect(parseSort('name')).toBe('color');
        expect(parseSort(null)).toBe('color');
    });

    test('each visit starts on every picture, keeping the colours and groups loaded before', () => {
        const signatures = new Map();
        const handGroups = new Map([['a', 'g']]);
        const earlier = { ...startPageState({ cardSize: 'small', sort: 'size' }), filter: 'shops' as const, signatures, handGroups };
        expect(startPageState({ cardSize: 'medium', sort: 'newest' }, earlier)).toEqual({
            filter: 'all', cardSize: 'medium', sort: 'newest', signatures, handGroups,
        });
    });
});

describe('the photos the page shows', () => {
    const sold = picture('sold', { name: 'Pink Hub signpost', first: 12 * DAY, sales: [createTrade(1, 2, 'Sunset', 3)] });
    const free = picture('free', { name: 'Penguin', first: 11 * DAY, places: [{ x: 10, y: 70, z: -20, world: 'overworld' }] });
    const state = startPageState({ cardSize: 'large' });
    const none: GallerySearch = { buy: '', pay: '', scope: EMPTY_SCOPE };

    test('every picture newest first in one group until the colours are in, and the count each filter shows', () => {
        const shown = showPhotos([free, sold], state, none);
        expect(hashes(shown.listed)).toEqual(['sold', 'free']);
        expect(shown.groups).toHaveLength(1);
        expect(shown.grouped).toBe(false);
        expect(shown.counts).toEqual({ shops: 1, placed: 1, all: 2 });
    });

    test('Placed shows the pictures that hang in an item frame, and says so when none does', () => {
        expect(hashes(showPhotos([free, sold], { ...state, filter: 'placed' }, none).listed)).toEqual(['free']);
        expect(showPhotos([sold], { ...state, filter: 'placed' }, none).empty).toBe('Nobody saw these pictures hanging yet.');
    });

    test('In shops leaves out the pictures the search\'s shops don\'t sell, and says so when none is left', () => {
        expect(hashes(showPhotos([free, sold], { ...state, filter: 'shops' }, none).listed)).toEqual(['sold']);
        const empty = showPhotos([free], { ...state, filter: 'shops' }, none);
        expect(empty.listed).toEqual([]);
        expect(empty.empty).toBe('None of these pictures is for sale in a shop right now.');
        expect(showPhotos([], state, none).empty).toBe('No map art yet.');
    });

    test('Also unsold shows the pictures the Buying field names, and those the search\'s shops sell', () => {
        expect(hashes(showPhotos([free, sold], state, { ...none, buy: 'penguin' }).listed)).toEqual(['sold', 'free']);
        expect(hashes(showPhotos([free], state, { ...none, buy: 'signpost' }).listed)).toEqual([]);
        expect(showPhotos([free], state, { ...none, buy: 'signpost' }).empty).toBe('No map art matches your search.');
    });

    test('a category on Buying filters the pictures too: only Map Art names them', () => {
        expect(hashes(showPhotos([free], state, { ...none, scope: { ...EMPTY_SCOPE, buyLens: 'claims' } }).listed)).toEqual([]);
        expect(hashes(showPhotos([free], state, { ...none, scope: { ...EMPTY_SCOPE, buyLens: 'mapart' } }).listed)).toEqual(['free']);
    });

    test('a Paying search shows only what the shops sell for it, even with Also unsold', () => {
        expect(hashes(showPhotos([free, sold], state, { ...none, pay: 'emerald' }).listed)).toEqual(['sold']);
    });

    test('the groups can be changed only when sorted by colour and the colours are in', () => {
        expect(showPhotos([free, sold], state, none).grouped).toBe(false);
        expect(showPhotos([free, sold], { ...state, signatures: new Map() }, none).grouped).toBe(true);
        expect(showPhotos([free, sold], { ...state, sort: 'newest', signatures: new Map() }, none).grouped).toBe(false);
        expect(showPhotos([free, sold], { ...state, sort: 'size', signatures: new Map() }, none).grouped).toBe(false);
    });
});

describe('an item\'s photos for the viewer', () => {
    const wall = picture('wall', { piece: { width: 2, height: 1, cells: [{ hash: 'left', rotation: 0 }, { hash: 'right', rotation: 1 }] } });
    const alone = picture('alone');

    test('each map shows as the larger picture it is part of, once', () => {
        expect(photosOf([alone, wall], { hashes: ['left', 'right', 'alone'], name: 'Bundle' })).toEqual([wall, alone]);
    });

    test('a map the gallery does not list shows on its own, under the item\'s name', () => {
        expect(photosOf([wall], { hashes: ['older'], name: 'Sunset' })).toEqual([{ hash: 'older', name: 'Sunset', places: [], at: 0, first: 0, sales: [] }]);
    });
});
