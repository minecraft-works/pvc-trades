import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { GalleryPicture } from './map-art-index.js';
import { describeCount, parseCardSize, photosOf, showPhotos, startPageState } from './map-art-page-state.js';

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

    test('each visit starts on every picture, uncounted, keeping the colours and groups loaded before', () => {
        const signatures = new Map();
        const handGroups = new Map([['a', 'g']]);
        const earlier = { ...startPageState({ cardSize: 'small', sort: 'name' }), count: '3 pictures', filter: 'shops' as const, signatures, handGroups };
        expect(startPageState({ cardSize: 'medium', sort: 'similar' }, earlier)).toEqual({
            count: '', filter: 'all', cardSize: 'medium', sort: 'similar', signatures, handGroups,
        });
    });

    test('the bar counts the pictures, and how many of them show while some are left out', () => {
        expect(describeCount(1, 1)).toBe('1 picture seen in the game');
        expect(describeCount(0, 0)).toBe('0 pictures seen in the game');
        expect(describeCount(12, 12)).toBe('12 pictures seen in the game');
        expect(describeCount(2, 12)).toBe('2 of 12 pictures');
    });
});

describe('the photos the page shows', () => {
    const sold = picture('sold', { name: 'Pink Hub signpost', first: 12 * DAY, sales: [createTrade(1, 2, 'Sunset', 3)] });
    const free = picture('free', { name: 'Penguin', first: 11 * DAY });
    const state = startPageState({ cardSize: 'large', sort: 'newest' });
    const none = { buy: '', pay: '' };

    test('every picture in one group in the chosen order', () => {
        const shown = showPhotos([free, sold], state, none);
        expect(hashes(shown.listed)).toEqual(['sold', 'free']);
        expect(shown.groups).toHaveLength(1);
        expect(shown.grouped).toBe(false);
    });

    test('In shops leaves out the pictures the search\'s shops don\'t sell, and says so when none is left', () => {
        expect(hashes(showPhotos([free, sold], { ...state, filter: 'shops' }, none).listed)).toEqual(['sold']);
        const empty = showPhotos([free], { ...state, filter: 'shops' }, none);
        expect(empty.listed).toEqual([]);
        expect(empty.empty).toBe('None of these pictures is for sale in a shop right now.');
        expect(showPhotos([], state, none).empty).toBe('No map art yet.');
    });

    test('All seen shows the pictures the Buying field names, and those the search\'s shops sell', () => {
        expect(hashes(showPhotos([free, sold], state, { buy: 'penguin', pay: '' }).listed)).toEqual(['sold', 'free']);
        expect(hashes(showPhotos([free], state, { buy: 'signpost', pay: '' }).listed)).toEqual([]);
        expect(showPhotos([free], state, { buy: 'signpost', pay: '' }).empty).toBe('No map art matches your search.');
    });

    test('a Paying search shows only what the shops sell for it, even with All seen', () => {
        expect(hashes(showPhotos([free, sold], state, { buy: '', pay: 'emerald' }).listed)).toEqual(['sold']);
    });

    test('by Similar the groups can be changed only once the colours are in', () => {
        expect(showPhotos([free, sold], { ...state, sort: 'similar' }, none).grouped).toBe(false);
        expect(showPhotos([free, sold], { ...state, sort: 'similar', signatures: new Map() }, none).grouped).toBe(true);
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
