import { describe, expect, test } from 'vitest';

import {
    addRecentSearch, describeRecentSearch, isEmptySearch, readRecentQuery, RECENT_SEARCHES, type RecentSearch, removeRecentSearch, type SearchState, toRecentQuery,
} from './recent-searches.js';
import { EMPTY_SCOPE, NO_FILTERS, type SearchScope } from './scope.js';

function search(buy: string, pay = '', scope: Partial<SearchScope> = {}): SearchState {
    return { buy, pay, scope: { ...EMPTY_SCOPE, ...scope } };
}

const VALERIA: Partial<SearchScope> = { shop: { owner: 'ValeriaShares' } };

describe('toRecentQuery and readRecentQuery', () => {
    test('a search survives the round trip through its query', () => {
        const state = search('elytra', 'diamond', {
            buyLens: 'food', payBiome: 'jungle', shop: { owner: 'Val', shop: 'Val Mart' },
            filters: { ...NO_FILTERS, bestPerItem: true }, priceChange: { direction: 'down', window: '24h' },
        });
        expect(readRecentQuery(toRecentQuery(state))).toEqual(state);
    });

    test('terms are trimmed and unset parts left out', () => {
        expect(toRecentQuery(search('  elytra ', '', VALERIA))).toBe('buy=elytra&owner=ValeriaShares');
    });
});

describe('isEmptySearch', () => {
    test.each([
        ['nothing', search(''), true],
        ['only spaces', search('  ', ' '), true],
        ['a Buying term', search('elytra'), false],
        ['a Paying term', search('', 'diamond'), false],
        ['only a pill', search('', '', VALERIA), false],
    ])('%s', (_case, state, expected) => {
        expect(isEmptySearch(state)).toBe(expected);
    });
});

describe('addRecentSearch', () => {
    const later = RECENT_SEARCHES.REFINE_WINDOW_MS + 1;

    test('puts a new search first', () => {
        const list = addRecentSearch([{ query: 'buy=sword', at: 0 }], search('elytra'), later);
        expect(list).toEqual([{ query: 'buy=elytra', at: later }, { query: 'buy=sword', at: 0 }]);
    });

    test('ignores an empty search', () => {
        const list: readonly RecentSearch[] = [{ query: 'buy=sword', at: 0 }];
        expect(addRecentSearch(list, search(' '), later)).toBe(list);
    });

    test('the newest search made again changes nothing, whatever its letter case', () => {
        const list: readonly RecentSearch[] = [{ query: 'buy=elytra', at: 0 }];
        expect(addRecentSearch(list, search('Elytra'), later)).toBe(list);
    });

    test('an older search made again moves to the front instead of repeating', () => {
        const list = addRecentSearch([{ query: 'buy=sword', at: 0 }, { query: 'buy=elytra', at: 0 }], search('elytra'), later);
        expect(list.map(entry => entry.query)).toEqual(['buy=elytra', 'buy=sword']);
    });

    test('keeps only the newest few', () => {
        let list: readonly RecentSearch[] = [];
        for (let index = 0; index <= RECENT_SEARCHES.MAX_ENTRIES; index++) {
            list = addRecentSearch(list, search(`item ${String(index)}`), index * later);
        }
        expect(list).toHaveLength(RECENT_SEARCHES.MAX_ENTRIES);
        expect(list[0]?.query).toBe(`buy=item+${String(RECENT_SEARCHES.MAX_ENTRIES)}`);
        expect(list.some(entry => entry.query === 'buy=item+0')).toBe(false);
    });

    test('a search that soon adds letters to the newest one replaces it', () => {
        const list = addRecentSearch([{ query: 'buy=ely&pay=dia', at: 0 }, { query: 'buy=sword', at: 0 }], search('Elytra', 'diamond'), 1000);
        expect(list.map(entry => entry.query)).toEqual(['buy=Elytra&pay=diamond', 'buy=sword']);
    });

    test.each([
        ['later on', search('elytra'), later],
        ['with other pills', search('elytra', '', VALERIA), 1000],
        ['with other letters', search('elder'), 1000],
        ['when the newest had no term', search('elytra', '', VALERIA), 1000, 'owner=ValeriaShares'],
    ])('a longer search %s is a search of its own', (_case, state, now, newest = 'buy=ely') => {
        const list = addRecentSearch([{ query: newest, at: 0 }], state, now);
        expect(list).toHaveLength(2);
    });

    test('only the newest search can be replaced by a refinement', () => {
        const list = addRecentSearch([{ query: 'buy=sword', at: 0 }, { query: 'buy=ely', at: 0 }], search('elytra'), 1000);
        expect(list.map(entry => entry.query)).toEqual(['buy=elytra', 'buy=sword', 'buy=ely']);
    });
});

describe('removeRecentSearch', () => {
    test('forgets one search', () => {
        const list = removeRecentSearch([{ query: 'buy=sword', at: 0 }, { query: 'buy=elytra', at: 0 }], 'buy=sword');
        expect(list).toEqual([{ query: 'buy=elytra', at: 0 }]);
    });
});

describe('describeRecentSearch', () => {
    test.each([
        ['a Buying term', search('elytra'), 'elytra', 'buying elytra'],
        ['both terms', search('elytra', 'diamond'), 'elytra ← diamond', 'buying elytra, paying diamond'],
        ['only a Paying term', search('', 'diamond'), '← diamond', 'paying diamond'],
        ['an owner', search('', '', VALERIA), 'by ValeriaShares', 'by ValeriaShares'],
        ['a shop', search('', '', { shop: { owner: 'Val', shop: 'Val Mart' } }), 'at Val Mart', 'at Val Mart'],
        ['a map art picture', search('', '', { picture: { key: 'ab12', name: 'Golden Raccoon' } }), 'picture Golden Raccoon', 'picture Golden Raccoon'],
        ['the admin shops', search('', '', { shop: { owner: 'Server Admins' } }), 'Admin shops', 'Admin shops'],
        [
            'categories and biomes',
            search('', '', { buyLens: 'food', buyBiome: 'jungle', payLens: 'currency' }),
            'Food · from Jungle ← Admin Currency', 'buying Food · from Jungle, paying Admin Currency',
        ],
        ['Nearby', search('', '', { ...VALERIA, nearby: { radius: 1000, origin: 'me' } }), 'by ValeriaShares · within 1k of me', 'by ValeriaShares, within 1k of me'],
        ['excluded categories', search('sword', '', { excludedLenses: ['mapart'] }), 'sword · not Map Art', 'buying sword · not Map Art'],
        [
            'filters and a price change',
            search('sword', '', { filters: { ...NO_FILTERS, bestPerItem: true }, priceChange: { direction: 'down', window: '24h' } }),
            'sword · Best per item · Cheapest ▼ 24 h', 'buying sword, Best per item, Cheapest ▼ 24 h',
        ],
    ])('%s', (_case, state, label, spoken) => {
        expect(describeRecentSearch(state)).toEqual({ label, spoken });
    });
});
