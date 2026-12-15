import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import type { Chain } from './chain-model.js';
import { type ChainScanOptions, type ChainScanStep, fromWireChains, getChainStarts, mergeScannedChains, scanChains, toWireChains } from './chain-scan.js';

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
] as const;

const VALUES: Readonly<Record<string, number | undefined>> = { 'Emerald': 1, 'Diamond': 10, 'Iron ingot': 1 / 16, 'Sota': 6, 'Netherite ingot': 50 };
const CASH: Readonly<Record<string, number | undefined>> = { 'Emerald': 1, 'Diamond': 9, 'Netherite ingot': 45 };

function options(extra: Partial<ChainScanOptions> = {}): ChainScanOptions {
    return {
        currencies: ['Emerald'],
        blockConversions: CONVERSIONS,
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

const CONVERSIONS: Readonly<BlockConversions> = {};

describe('getChainStarts', () => {
    test('starts each currency at each budget, worth a diamond or more, and one unit of a dearer one', () => {
        const starts = getChainStarts(options({ currencies: ['Emerald', 'Diamond', 'Sota', 'Netherite ingot'], budgets: [1, 4] }));
        expect(starts).toEqual([
            { name: 'Emerald', amount: 10 }, { name: 'Diamond', amount: 1 },
            { name: 'Emerald', amount: 40 }, { name: 'Diamond', amount: 4 }, { name: 'Sota', amount: 6 },
            { name: 'Netherite ingot', amount: 1 },
        ]);
    });

    test('searches a start that two budgets buy once', () => {
        const starts = getChainStarts(options({ currencies: ['Diamond'], budgets: [1, 1.5] }));
        expect(starts).toEqual([{ name: 'Diamond', amount: 1 }]);
    });
});

function makeChain(legs: readonly Trade[], startValue: number, profit: number): Chain {
    return {
        startValue, profit,
        start: { name: 'Emerald', amount: startValue }, distance: 0,
        end: { name: 'Emerald', amount: startValue + profit }, leftovers: [],
        legs: legs.map(trade => ({ trade, uses: 1, paid: { name: trade.costName, amount: 1 }, got: { name: trade.resultName, amount: 1 }, gain: undefined })),
    };
}

describe('mergeScannedChains', () => {
    const [ann, ben, cy] = TRADES;

    test('ranks by profit, not by how many times the start it is worth', () => {
        const doubles = makeChain([ann, ben], 10, 10);
        const gainsMore = makeChain([cy], 100, 20);
        expect(mergeScannedChains([[doubles], [gainsMore]])).toEqual([gainsMore, doubles]);
    });

    test('leaves out a chain that starts with the same trade as a more profitable one', () => {
        const best = makeChain([ann, ben, cy], 10, 50);
        expect(mergeScannedChains([[best], [makeChain([ann, cy], 10, 20)]])).toEqual([best]);
    });
});

describe('wire chains', () => {
    test('post each trade as its index and get the same trades back', () => {
        const chain = makeChain(TRADES, 10, 50);
        const wire = toWireChains([chain], new Map(TRADES.map((trade, index) => [trade, index])));
        expect(wire[0]?.legs.map(leg => leg.trade)).toEqual([0, 1, 2]);
        expect(fromWireChains(wire, TRADES)).toEqual([chain]);
        expect(fromWireChains(wire, TRADES.slice(0, 2))).toEqual([]);
    });
});

describe('scanChains', () => {
    test('shows a route found at several budgets once, starting with what it needs', () => {
        const step = lastStep(options());
        expect(step).toMatchObject({ searched: 3, total: 3, done: true });
        expect(step?.chains.map(chain => [chain.start.amount, chain.profit])).toEqual([[10, 50]]);
    });

    test('searches only the starts it is given', () => {
        expect(lastStep(options({ starts: [{ name: 'Emerald', amount: 10 }] }))).toMatchObject({ searched: 1, total: 1 });
    });

    test('leaves out chains that gain less than the smallest profit, in diamonds', () => {
        expect(lastStep(options({ minProfit: 6 }))?.chains).toEqual([]);
    });
});
