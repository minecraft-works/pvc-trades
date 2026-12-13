import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { GalleryPicture } from './map-art-index.js';
import { describeCount, parseCardSize, photosOf, showPhotos, SIZES, startPageState, stepOption } from './map-art-page-state.js';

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
        const earlier = { ...startPageState({ cardSize: 'small', sort: 'name' }), count: '3 pictures', filter: 'sale' as const, signatures, handGroups };
        expect(startPageState({ cardSize: 'medium', sort: 'similar' }, earlier)).toEqual({
            count: '', filter: 'all', cardSize: 'medium', sort: 'similar', signatures, handGroups,
        });
    });

    test('the arrow keys step through a control\'s options, round from either end', () => {
        expect(stepOption(SIZES, 2, 'ArrowRight')?.value).toBe('small');
        expect(stepOption(SIZES, 0, 'ArrowLeft')?.value).toBe('large');
        expect(stepOption(SIZES, 0, 'ArrowRight')?.value).toBe('medium');
        expect(stepOption(SIZES, -1, 'ArrowRight')?.value).toBe('small');
        expect(stepOption(SIZES, 0, 'Enter')).toBeUndefined();
    });

    test('the title counts the pictures', () => {
        expect(describeCount(1)).toBe('1 picture seen in the game');
        expect(describeCount(0)).toBe('0 pictures seen in the game');
        expect(describeCount(12)).toBe('12 pictures seen in the game');
    });
});

describe('the photos the page shows', () => {
    const sold = picture('sold', { first: 12 * DAY, sales: [createTrade(1, 2, 'Sunset', 3)] });
    const free = picture('free', { first: 11 * DAY });
    const state = startPageState({ cardSize: 'large', sort: 'newest' });

    test('every picture in one group in the chosen order', () => {
        const shown = showPhotos([free, sold], state);
        expect(hashes(shown.listed)).toEqual(['sold', 'free']);
        expect(shown.groups).toHaveLength(1);
        expect(shown.grouped).toBe(false);
    });

    test('For sale leaves out the pictures nobody sells, and says so when none is left', () => {
        expect(hashes(showPhotos([free, sold], { ...state, filter: 'sale' }).listed)).toEqual(['sold']);
        const none = showPhotos([free], { ...state, filter: 'sale' });
        expect(none.listed).toEqual([]);
        expect(none.empty).toBe('None of these pictures is for sale in a shop right now.');
        expect(showPhotos([], state).empty).toBe('No map art yet.');
    });

    test('by Similar the groups can be changed only once the colours are in', () => {
        expect(showPhotos([free, sold], { ...state, sort: 'similar' }).grouped).toBe(false);
        expect(showPhotos([free, sold], { ...state, sort: 'similar', signatures: new Map() }).grouped).toBe(true);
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
