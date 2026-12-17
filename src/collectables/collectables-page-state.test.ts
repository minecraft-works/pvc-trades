import { describe, expect, test } from 'vitest';

import type { Trade } from '../types.js';
import type { Collectable, CollectableKind } from './collectable-items.js';
import { countKinds, describeCount, describePlace, groupCollectables, parseSort, showCollectables, START_STATE } from './collectables-page-state.js';

const trade = {} as Trade;

function collectable(name: string, kind: CollectableKind, sold: number, wanted: number, searchText = name.toLowerCase()): Collectable {
    return {
        name, kind, searchText, key: name, item: { name, type: 'PAPER', amount: 1 }, reasons: ['lore'], overMax: [], variants: 1, seenInGame: false, places: [],
        sold: Array.from({ length: sold }, () => trade), wanted: Array.from({ length: wanted }, () => trade),
    };
}

const all = [
    collectable('BB Coin', 'coins', 5, 9),
    collectable('Revenge', 'gear', 4, 3, 'revenge part of the warden set netherite helmet'),
    collectable('GCU Coin', 'coins', 0, 20),
    collectable('Playtime Certificate', 'papers', 1, 1),
    collectable('Nerchius Poop', 'other', 1, 1),
];

/**
 * The groups' labels and their items' names
 * @param groups - The groups
 * @returns Them as pairs
 */
function names(groups: ReturnType<typeof groupCollectables>): (readonly [string, string[]])[] {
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
    test('one group per kind that has collectables, in the page\'s order, the most traded first in each', () => {
        expect(names(groupCollectables(all, START_STATE))).toEqual([
            ['Armour & tools', ['Revenge']],
            ['Tickets & certificates', ['Playtime Certificate']],
            ['Coins & tokens', ['GCU Coin', 'BB Coin']],
            ['Other', ['Nerchius Poop']],
        ]);
    });

    test('by name within each group', () => {
        expect(names(groupCollectables(all, { ...START_STATE, sort: 'name' }))[2]).toEqual(['Coins & tokens', ['BB Coin', 'GCU Coin']]);
    });

    test('one kind', () => {
        expect(names(groupCollectables(all, { ...START_STATE, kind: 'coins' }))).toEqual([['Coins & tokens', ['GCU Coin', 'BB Coin']]]);
        expect(groupCollectables(all.slice(0, 1), { ...START_STATE, kind: 'gear' })).toEqual([]);
    });
});

describe('showCollectables', () => {
    const none = { buy: '', pay: '' };

    test('All seen without a search shows every collectable', () => {
        expect(keys(showCollectables(all, new Set(), 'all', none))).toHaveLength(5);
    });

    test('All seen with Buying text: those the search\'s shops trade, and those whose name or lore every word matches', () => {
        expect(keys(showCollectables(all, new Set(['BB Coin']), 'all', { buy: '  Warden  helmet ', pay: '' }))).toEqual(['BB Coin', 'Revenge']);
    });

    test('In shops, or any Paying text, shows only those the search\'s shops trade', () => {
        expect(keys(showCollectables(all, new Set(['BB Coin']), 'shops', none))).toEqual(['BB Coin']);
        expect(keys(showCollectables(all, new Set(['BB Coin']), 'all', { buy: 'warden', pay: 'emerald' }))).toEqual(['BB Coin']);
    });
});

describe('the bar', () => {
    test('counts per kind, and the count shown while filtered', () => {
        expect(countKinds(all)).toEqual({ all: 5, gear: 1, papers: 1, coins: 2, claims: 0, eggs: 0, other: 1 });
        expect(describeCount(5, 5)).toBe('5');
        expect(describeCount(1, 5)).toBe('1 of 5');
    });

    test('a stored order that isn\'t one, such as the old "rarest first", is the first', () => {
        expect(parseSort('name')).toBe('name');
        expect(parseSort('rare')).toBe('traded');
        expect(parseSort(undefined)).toBe('traded');
    });
});

describe('describePlace', () => {
    test('coordinates with minus signs, the world after them but the overworld', () => {
        expect(describePlace({ x: 812, y: 70, z: -1204, world: 'overworld' })).toBe('812, 70, \u22121204');
        expect(describePlace({ x: -3, y: 64, z: 5, world: 'the_nether' })).toBe('\u22123, 64, 5 in the Nether');
        expect(describePlace({ x: 0, y: 64, z: 0, world: 'the_end' })).toBe('0, 64, 0 in the End');
    });
});