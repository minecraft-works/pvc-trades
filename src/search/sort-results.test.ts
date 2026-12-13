/**
 * Unit tests for search/sort-results.ts
 */

import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import type { DeviationResult } from './deviation.js';
import { type ColumnSort, getNextColumnSort, type SortColumn, type SortDirection, sortResults } from './sort-results.js';
import type { FilterResult } from './trade-filter.js';

const EMERALD = 'EMERALD';
const EMERALD_LOWER = 'emerald';
const ITEM = 'ITEM';
const OVERWORLD = 'overworld';
const EMERALD_TITLE = 'Emerald';

// Helper function to create a trade with specific coordinates for tests
const createTradeWithCoords = (name: string, x: number, z: number): Trade => ({
    x, z,
    y: 64, world: OVERWORLD,
    item1: { type: EMERALD, name: '', amount: 1 },
    item2: undefined,
    resultItem: { name, type: ITEM, amount: 1 },
    stock: 1,
    displayStock: 1,
    resultText: name.toLowerCase(),
    costText: EMERALD_LOWER,
    loreText: '',
    shulkerItems: undefined,
    resultName: name,
    resultAmount: 1,
    costName: EMERALD_TITLE
});

describe('sortResults', () => {
    test('sorts by result-amt descending', () => {
        const results: FilterResult[] = [
            { trade: createTrade(10, 1, 'A', 1), matchResult: true, matchCost: false, displayName: 'A', displayAmount: 10 },
            { trade: createTrade(50, 1, 'B', 1), matchResult: true, matchCost: false, displayName: 'B', displayAmount: 50 },
            { trade: createTrade(25, 1, 'C', 1), matchResult: true, matchCost: false, displayName: 'C', displayAmount: 25 }
        ];
        const sorted0 = sortResults(results, new Map([['result-amt', 'desc']]));
        expect(sorted0[0]!.trade.resultName).toBe('B');
        expect(sorted0[1]!.trade.resultName).toBe('C');
        expect(sorted0[2]!.trade.resultName).toBe('A');
    });

    test('sorts by result-name ascending', () => {
        const results: FilterResult[] = [
            { trade: createTrade(1, 1, 'Zebra', 1), matchResult: true, matchCost: false, displayName: 'Zebra', displayAmount: 1 },
            { trade: createTrade(1, 1, 'Apple', 1), matchResult: true, matchCost: false, displayName: 'Apple', displayAmount: 1 },
            { trade: createTrade(1, 1, 'Mango', 1), matchResult: true, matchCost: false, displayName: 'Mango', displayAmount: 1 }
        ];
        const sorted1 = sortResults(results, new Map([['result-name', 'asc']]));
        expect(sorted1[0]!.trade.resultName).toBe('Apple');
        expect(sorted1[1]!.trade.resultName).toBe('Mango');
        expect(sorted1[2]!.trade.resultName).toBe('Zebra');
    });

    test('sorts by distance descending', () => {
        const results: FilterResult[] = [
            { trade: createTradeWithCoords('Near', 10, 10), matchResult: true, matchCost: false, displayName: 'Near', displayAmount: 1 },
            { trade: createTradeWithCoords('Far', 1000, 1000), matchResult: true, matchCost: false, displayName: 'Far', displayAmount: 1 },
            { trade: createTradeWithCoords('Mid', 100, 100), matchResult: true, matchCost: false, displayName: 'Mid', displayAmount: 1 }
        ];
        const sorted3 = sortResults(results, new Map([['distance', 'desc']]));
        expect(sorted3[0]!.trade.resultName).toBe('Far');
        expect(sorted3[1]!.trade.resultName).toBe('Mid');
        expect(sorted3[2]!.trade.resultName).toBe('Near');
    });

    test('sorts by distance ascending', () => {
        const results: FilterResult[] = [
            { trade: createTradeWithCoords('Far', 1000, 1000), matchResult: true, matchCost: false, displayName: 'Far', displayAmount: 1 },
            { trade: createTradeWithCoords('Near', 10, 10), matchResult: true, matchCost: false, displayName: 'Near', displayAmount: 1 },
            { trade: createTradeWithCoords('Mid', 100, 100), matchResult: true, matchCost: false, displayName: 'Mid', displayAmount: 1 }
        ];
        const sorted4 = sortResults(results, new Map([['distance', 'asc']]));
        expect(sorted4[0]!.trade.resultName).toBe('Near');
        expect(sorted4[1]!.trade.resultName).toBe('Mid');
        expect(sorted4[2]!.trade.resultName).toBe('Far');
    });

    test('distance uses euclidean distance from origin', () => {
        // Distance = sqrt(x^2 + z^2)
        // A: sqrt(300^2 + 400^2) = sqrt(250000) = 500
        // B: sqrt(100^2 + 100^2) = sqrt(20000) ≈ 141
        // C: sqrt(0^2 + 600^2) = 600
        const results: FilterResult[] = [
            { trade: createTradeWithCoords('A', 300, 400), matchResult: true, matchCost: false, displayName: 'A', displayAmount: 1 },
            { trade: createTradeWithCoords('B', 100, 100), matchResult: true, matchCost: false, displayName: 'B', displayAmount: 1 },
            { trade: createTradeWithCoords('C', 0, 600), matchResult: true, matchCost: false, displayName: 'C', displayAmount: 1 }
        ];
        const sorted5 = sortResults(results, new Map([['distance', 'asc']]));
        expect(sorted5[0]!.trade.resultName).toBe('B'); // ~141
        expect(sorted5[1]!.trade.resultName).toBe('A'); // 500
        expect(sorted5[2]!.trade.resultName).toBe('C'); // 600
    });

    test('distance normalizes nether coordinates to overworld blocks', () => {
        const nether = { ...createTradeWithCoords('Nether', 100, 0), world: 'World_nether' };
        const overworld = createTradeWithCoords('Overworld', 500, 0);
        const results: FilterResult[] = [
            { trade: nether, matchResult: true, matchCost: false, displayName: 'Nether', displayAmount: 1 },
            { trade: overworld, matchResult: true, matchCost: false, displayName: 'Overworld', displayAmount: 1 },
        ];
        // Nether (100, 0) is 800 overworld blocks away, farther than overworld (500, 0)
        const sorted = sortResults(results, new Map([['distance', 'asc']]));
        expect(sorted.map(r => r.trade.resultName)).toEqual(['Overworld', 'Nether']);
    });

    test('distance measures from the given origin, such as the player', () => {
        const results: FilterResult[] = [
            { trade: createTradeWithCoords('Spawn', 0, 0), matchResult: true, matchCost: false, displayName: 'Spawn', displayAmount: 1 },
            { trade: createTradeWithCoords('Home', 2000, 0), matchResult: true, matchCost: false, displayName: 'Home', displayAmount: 1 },
        ];
        // A player in the Nether at (250, 0) stands at overworld (2000, 0)
        const sorted = sortResults(results, new Map([['distance', 'asc']]), undefined, { x: 250, z: 0, world: 'the_nether', kind: 'live' });
        expect(sorted.map(r => r.trade.resultName)).toEqual(['Home', 'Spawn']);
    });
});

const resultOf = (trade: Trade): FilterResult => ({ trade, matchResult: true, matchCost: false, displayName: trade.resultName, displayAmount: 1 });
const names = (results: readonly FilterResult[]): string[] => results.map(result => result.trade.resultName);

describe('sortResults with several columns', () => {
    test('returns the results unchanged without a sort column', () => {
        const results = [resultOf(createTrade(1, 1, 'B', 1)), resultOf(createTrade(1, 1, 'A', 1))];
        expect(sortResults(results, new Map())).toBe(results);
    });

    test('breaks ties by the next column in priority order', () => {
        const results = [createTrade(2, 1, 'B', 1), createTrade(1, 1, 'C', 1), createTrade(2, 1, 'A', 1)].map(resultOf);
        expect(names(sortResults(results, new Map([['result-amt', 'desc'], ['result-name', 'asc']])))).toEqual(['A', 'B', 'C']);
    });

    test('sinks admin shops by stock, whatever the direction', () => {
        const admin = { ...createTrade(1, 1, 'Admin', 1), shopOwner: 'Server Admins' };
        const results = [admin, createTrade(1, 1, 'Few', 1), createTrade(1, 1, 'Many', 9)].map(resultOf);
        expect(names(sortResults(results, new Map([['stock', 'desc']])))).toEqual(['Many', 'Few', 'Admin']);
        expect(names(sortResults(results, new Map([['stock', 'asc']])))).toEqual(['Few', 'Many', 'Admin']);
    });

    test('sorts deals with unknown deals and estimates last, whatever the direction', () => {
        const deviations = new Map<string, DeviationResult>([
            ['Cheap', { ratio: 0.5, percent: -50, text: '-50%', isGood: true, basis: 'market' }],
            ['Dear', { ratio: 2, percent: 100, text: '+100%', isGood: false, basis: 'market' }],
            ['Guess', { ratio: 0.1, percent: -90, text: '-90%', isGood: true, basis: 'estimate' }],
        ]);
        const results = ['Unknown', 'Guess', 'Dear', 'Cheap'].map(name => resultOf(createTrade(1, 1, name, 1)));
        const getDeviation = (trade: Trade): DeviationResult | undefined => deviations.get(trade.resultName);
        expect(names(sortResults(results, new Map([['dev', 'asc']]), getDeviation))).toEqual(['Cheap', 'Dear', 'Guess', 'Unknown']);
        expect(names(sortResults(results, new Map([['dev', 'desc']]), getDeviation))).toEqual(['Dear', 'Cheap', 'Guess', 'Unknown']);
    });

    test('sorts by total cost amount', () => {
        const results = [createTrade(1, 5, 'Mid', 1), createTrade(1, 9, 'High', 1), createTrade(1, 1, 'Low', 1)].map(resultOf);
        expect(names(sortResults(results, new Map([['cost-amt', 'asc']])))).toEqual(['Low', 'Mid', 'High']);
    });

    test('keeps the order for deals without a deviation lookup', () => {
        const results = ['B', 'A'].map(name => resultOf(createTrade(1, 1, name, 1)));
        expect(names(sortResults(results, new Map([['dev', 'asc']])))).toEqual(['B', 'A']);
    });
});

describe('getNextColumnSort', () => {
    /**
     * Directions after clicking a column again and again
     * @param column - Clicked column
     * @param start - Its sort before the first click
     * @param clicks - How many clicks
     * @returns Direction after each click
     */
    function clickTimes(column: SortColumn, start: ColumnSort, clicks: number): (SortDirection | undefined)[] {
        const directions: (SortDirection | undefined)[] = [];
        let sort = start;
        for (let click = 0; click < clicks; click++) {
            sort = getNextColumnSort(column, sort);
            directions.push(sort.direction);
        }
        return directions;
    }
    const unsorted: ColumnSort = { direction: undefined, reversed: false };

    test('a number column sorts high to low, then reverses, then stops', () => {
        expect(clickTimes('stock', unsorted, 4)).toEqual(['desc', 'asc', undefined, 'desc']);
    });

    test('a name column sorts A to Z, then reverses, then stops', () => {
        expect(clickTimes('result-name', unsorted, 3)).toEqual(['asc', 'desc', undefined]);
    });

    test('the first click on the default Deal sort reverses it, the next one stops it', () => {
        expect(clickTimes('dev', { direction: 'asc', reversed: false }, 3)).toEqual(['desc', undefined, 'desc']);
    });
});