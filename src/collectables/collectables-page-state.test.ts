import { describe, expect, test } from 'vitest';

import { EMPTY_SCOPE } from '../search/scope.js';
import type { Trade } from '../types.js';
import type { GallerySearch } from '../views/gallery-filter.js';
import type { Collectable } from './collectable-items.js';
import { describePlace, groupCollectables, type InShops, inShopsOf, layerCollectables, parseSort, showCollectables } from './collectables-page-state.js';

const trade = { resultItem: { name: '', type: 'PAPER', amount: 1 } } as Trade;

function collectable(name: string, group: Collectable['group'], sold: number, wanted: number, searchText = name.toLowerCase()): Collectable {
    return {
        name, group, searchText, first: 0, key: name, item: { name, type: 'PAPER', amount: 1 }, reasons: ['lore'], overMax: [], effects: [], variants: 1, seenInGame: false, places: [],
        sold: Array.from({ length: sold }, () => trade), wanted: Array.from({ length: wanted }, () => trade), tradeSearch: undefined,
    };
}

const all = [
    collectable('BB Coin', 'community', 5, 9),
    collectable('Revenge', 'wearables', 4, 3, 'revenge part of the warden set netherite helmet'),
    collectable('GCU Coin', 'gcu', 0, 20),
    collectable('Playtime Certificate', 'playtime', 1, 1),
    collectable('Nerchius Poop', 'other', 1, 1),
];

/**
 * The groups' labels and their items' names
 * @param groups - The groups
 * @returns Them as pairs
 */
function names(groups: ReturnType<typeof groupCollectables>): (readonly [string | undefined, string[]])[] {
    return groups.map(group => [group.label, group.items.map(item => item.name)] as const);
}

/**
 * The keys of the collectables shown
 * @param shown - What showCollectables gave
 * @returns Their keys, in order
 */
function keys(shown: ReturnType<typeof showCollectables>): string[] {
    return shown.map(item => item.key);
}

describe('groupCollectables', () => {
    test('grouped by name, those in none last, by name in each with numbers as numbers', () => {
        const events = [collectable('GCU Events Collectible: 10', 'gcu', 1, 0), collectable('GCU Events Collectible: 9', 'gcu', 1, 0)];
        expect(names(groupCollectables([...all, ...events]))).toEqual([
            ['Armor & Wings', ['Revenge']],
            ['Community Coins', ['BB Coin']],
            ['GCU Union', ['GCU Coin', 'GCU Events Collectible: 9', 'GCU Events Collectible: 10']],
            ['Playtime & AFK', ['Playtime Certificate']],
            ['Other', ['Nerchius Poop']],
        ]);
    });

    test('newest first is one flat list without groups, ties by name with numbers as numbers', () => {
        const timed = [
            { ...collectable('Old Coin', 'community', 1, 0), first: 100 },
            { ...collectable('New Helmet', 'wearables', 1, 0), first: 300 },
            collectable('Never Reported 10', 'other', 1, 0),
            collectable('Never Reported 2', 'other', 1, 0),
        ];
        expect(names(groupCollectables(timed, 'newest'))).toEqual([
            [undefined, ['New Helmet', 'Old Coin', 'Never Reported 2', 'Never Reported 10']],
        ]);
        expect(groupCollectables([], 'newest')).toEqual([]);
    });
});

describe('parseSort', () => {
    test('keeps a known sort and falls back to type', () => {
        expect(parseSort('type')).toBe('type');
        expect(parseSort('newest')).toBe('newest');
        expect(parseSort('other')).toBe('type');
        expect(parseSort(null)).toBe('type');
        expect(parseSort(undefined)).toBe('type');
    });
});

/**
 * What the search's trades have when they only sell
 * @param names - The keys they sell
 * @returns Them, and nothing taken
 */
function sold(...names: string[]): InShops {
    return { sold: new Set(names), wanted: new Set() };
}

describe('showCollectables', () => {
    const none: GallerySearch = { buy: '', pay: '', scope: EMPTY_SCOPE };

    test('All without a search shows every collectable', () => {
        expect(keys(showCollectables(all, sold(), 'all', none))).toHaveLength(5);
    });

    test('All with Buying text: those the search\'s trades sell, and those whose name or lore every word matches', () => {
        expect(keys(showCollectables(all, sold('BB Coin'), 'all', { ...none, buy: '  Warden  helmet ' }))).toEqual(['BB Coin', 'Revenge']);
    });

    test('In shops, or any Paying text, shows only those the search\'s trades have', () => {
        expect(keys(showCollectables(all, sold('BB Coin'), 'shops', none))).toEqual(['BB Coin']);
        expect(keys(showCollectables(all, sold('BB Coin'), 'all', { ...none, buy: 'warden', pay: 'emerald' }))).toEqual(['BB Coin']);
    });

    test('Placed shows those players saw in an item frame or display, sold or not', () => {
        const frame = { x: 4, y: 70, z: -9, world: 'overworld' as const, at: 1 };
        const placed = all.map(item => (item.name === 'GCU Coin' || item.name === 'Revenge' ? { ...item, places: [frame] } : item));
        expect(keys(showCollectables(placed, sold('Revenge'), 'placed', none))).toEqual(['Revenge', 'GCU Coin']);
        expect(keys(showCollectables(placed, sold(), 'placed', { ...none, buy: 'coin' }))).toEqual(['GCU Coin']);
    });

    test('what the search\'s trades only take shows when it names nothing else to buy', () => {
        const taken: InShops = { sold: new Set(), wanted: new Set(['GCU Coin']) };
        expect(keys(showCollectables(all, taken, 'shops', { ...none, pay: 'coin' }))).toEqual(['GCU Coin']);
        expect(keys(showCollectables(all, taken, 'shops', { ...none, buy: 'revenge' }))).toEqual([]);
    });

    test('the search\'s trades\' collectables split into those they sell and those they take', () => {
        const found = inShopsOf(all);
        expect([...found.sold]).toEqual(['BB Coin', 'Revenge', 'Playtime Certificate', 'Nerchius Poop']);
        expect(found.wanted.has('GCU Coin')).toBe(true);
    });
});

describe('layerCollectables', () => {
    test('what the view shows with the same choice, with the search\'s shops that sell or take each one', () => {
        const atShop = { ...trade, x: 1, y: 64, z: 2, world: 'overworld' } as Trade;
        const frame = { x: 4, y: 70, z: -9, world: 'overworld' as const, at: 1 };
        const everything = all.map(item => (item.name === 'GCU Coin' ? { ...item, places: [frame] } : item));
        const inSearch = [{ ...collectable('BB Coin', 'community', 0, 0), sold: [atShop], wanted: [atShop] }];
        const none: GallerySearch = { buy: '', pay: '', scope: EMPTY_SCOPE };
        expect(layerCollectables(everything, inSearch, 'shops', none).map(({ item }) => item))
            .toEqual([{ key: 'BB Coin', trades: [atShop, atShop], places: [] }]);
        expect(layerCollectables(everything, inSearch, 'placed', none).map(({ item }) => item))
            .toEqual([{ key: 'GCU Coin', trades: [], places: [frame] }]);
    });
});

describe('describePlace', () => {
    test('coordinates with minus signs, the world after them but the overworld', () => {
        expect(describePlace({ x: 812, y: 70, z: -1204, world: 'overworld' })).toBe('812, 70, \u22121204');
        expect(describePlace({ x: -3, y: 64, z: 5, world: 'the_nether' })).toBe('\u22123, 64, 5 in the Nether');
        expect(describePlace({ x: 0, y: 64, z: 0, world: 'the_end' })).toBe('0, 64, 0 in the End');
    });
});