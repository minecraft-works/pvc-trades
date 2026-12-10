import { beforeAll, describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { blockConversionsStore } from '../stores/index.js';
import type { Trade } from '../types.js';
import { type ChainScanOptions, type ChainScanStep, getChainStarts, scanChains } from './chain-scan.js';

function makeTrade(owner: string, x: number, gives: readonly [number, string], takes: readonly [number, string], stock: number): Trade {
    return processTrade(
        { stock, resultItem: { type: gives[1], name: '', amount: gives[0] }, item1: { type: takes[1], name: '', amount: takes[0] } },
        { shopOwner: owner, location: `${String(x)}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

// Emerald → iron → diamond → emerald: 10 emeralds become 60, the most the stock allows
const TRADES = [
    makeTrade('Ann', 0, [32, 'IRON_INGOT'], [1, 'EMERALD'], 10),
    makeTrade('Ben', 300, [1, 'DIAMOND'], [64, 'IRON_INGOT'], 5),
    makeTrade('Cy', 600, [12, 'EMERALD'], [1, 'DIAMOND'], 5),
];

const VALUES: Readonly<Record<string, number | undefined>> = { 'Emerald': 1, 'Diamond': 10, 'Iron ingot': 1 / 16, 'Netherite ingot': 50 };
const CASH: Readonly<Record<string, number | undefined>> = { 'Emerald': 1, 'Diamond': 9, 'Netherite ingot': 45 };

function options(extra: Partial<ChainScanOptions> = {}): ChainScanOptions {
    return {
        currencies: ['Emerald'],
        diamondValue: 10,
        budgets: [1, 2, 4],
        getValue: name => VALUES[name],
        getCashValue: name => CASH[name],
        ...extra,
    };
}

function lastStep(scanOptions: ChainScanOptions): ChainScanStep | undefined {
    return [...scanChains(TRADES, scanOptions)].at(-1);
}

beforeAll(() => {
    blockConversionsStore.set({});
});

describe('getChainStarts', () => {
    test('starts each currency at each budget it fits, with what the budget buys', () => {
        const starts = getChainStarts(options({ currencies: ['Emerald', 'Diamond', 'Netherite ingot'], budgets: [1, 4] }));
        expect(starts).toEqual([
            { name: 'Emerald', amount: 10 }, { name: 'Diamond', amount: 1 },
            { name: 'Emerald', amount: 40 }, { name: 'Diamond', amount: 4 },
        ]);
    });
});

describe('scanChains', () => {
    test('shows a route found at several budgets once, at the budget it multiplies most', () => {
        const step = lastStep(options());
        expect(step).toMatchObject({ searched: 3, total: 3, done: true });
        expect(step?.chains.map(chain => [chain.start.amount, chain.profit])).toEqual([[10, 50]]);
    });

    test('leaves out chains that gain less than the smallest profit, in diamonds', () => {
        expect(lastStep(options({ minProfit: 6 }))?.chains).toEqual([]);
    });
});
