/**
 * Unit tests for search/sort-results.ts
 */

import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { FilterResult, Trade } from '../types.js';
import { sortResults } from './sort-results.js';

const EMERALD = 'EMERALD';
const EMERALD_LOWER = 'emerald';
const ITEM = 'ITEM';
const OVERWORLD = 'overworld';
const THE_NETHER = 'the_nether';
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
        const sorted0 = sortResults(results, 'result-amt', 'desc');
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
        const sorted1 = sortResults(results, 'result-name', 'asc');
        expect(sorted1[0]!.trade.resultName).toBe('Apple');
        expect(sorted1[1]!.trade.resultName).toBe('Mango');
        expect(sorted1[2]!.trade.resultName).toBe('Zebra');
    });

    test('sorts by world ascending', () => {
        const results: FilterResult[] = [
            { trade: createTrade(1, 1, 'A', 1, THE_NETHER), matchResult: true, matchCost: false, displayName: 'A', displayAmount: 1 },
            { trade: createTrade(1, 1, 'B', 1, OVERWORLD), matchResult: true, matchCost: false, displayName: 'B', displayAmount: 1 },
            { trade: createTrade(1, 1, 'C', 1, 'the_end'), matchResult: true, matchCost: false, displayName: 'C', displayAmount: 1 }
        ];
        const sorted2 = sortResults(results, 'world', 'asc');
        expect(sorted2[0]!.trade.world).toBe(OVERWORLD);
        expect(sorted2[1]!.trade.world).toBe('the_end');
        expect(sorted2[2]!.trade.world).toBe(THE_NETHER);
    });

    test('sorts by distance descending', () => {
        const results: FilterResult[] = [
            { trade: createTradeWithCoords('Near', 10, 10), matchResult: true, matchCost: false, displayName: 'Near', displayAmount: 1 },
            { trade: createTradeWithCoords('Far', 1000, 1000), matchResult: true, matchCost: false, displayName: 'Far', displayAmount: 1 },
            { trade: createTradeWithCoords('Mid', 100, 100), matchResult: true, matchCost: false, displayName: 'Mid', displayAmount: 1 }
        ];
        const sorted3 = sortResults(results, 'distance', 'desc');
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
        const sorted4 = sortResults(results, 'distance', 'asc');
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
        const sorted5 = sortResults(results, 'distance', 'asc');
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
        const sorted = sortResults(results, 'distance', 'asc');
        expect(sorted.map(r => r.trade.resultName)).toEqual(['Overworld', 'Nether']);
    });
});
