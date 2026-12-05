import { describe, expect, test } from 'vitest';

import { buildWatchlistFragment, parseWatchlistFragment } from './watchlist-link.js';

describe('watchlist links', () => {
    test('names survive a round trip, also with commas and spaces', () => {
        const text = buildWatchlistFragment(['Elytra', 'Totem of undying', 'Odd, name']);
        expect(text).toBe('elytra,totem%20of%20undying,odd%2C%20name');
        expect(parseWatchlistFragment(text ?? '')).toEqual(['elytra', 'totem of undying', 'odd, name']);
    });

    test('doubles and blanks are left out', () => {
        expect(buildWatchlistFragment(['Elytra', 'elytra', ' ', 'Bell'])).toBe('elytra,bell');
        expect(parseWatchlistFragment('elytra,,ELYTRA,bell')).toEqual(['elytra', 'bell']);
    });

    test('nothing to share, or too much, gives no link', () => {
        expect(buildWatchlistFragment([])).toBeUndefined();
        expect(buildWatchlistFragment(Array.from({ length: 61 }, (_, index) => `item ${index}`))).toBeUndefined();
        expect(buildWatchlistFragment(['x'.repeat(81)])).toBeUndefined();
    });

    test('an invalid link is an empty list', () => {
        expect(parseWatchlistFragment('%E0%A4%A')).toEqual([]);
        expect(parseWatchlistFragment('x'.repeat(81))).toEqual([]);
        expect(parseWatchlistFragment(Array.from({ length: 61 }, (_, index) => `a${index}`).join(','))).toEqual([]);
        expect(parseWatchlistFragment('')).toEqual([]);
    });
});
