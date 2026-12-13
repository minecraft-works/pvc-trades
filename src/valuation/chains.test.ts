import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { type ChainSearchOptions, type ChainSearchStep, searchChains } from './chains.js';

interface Offer {
    readonly owner: string;
    readonly x: number;
    readonly gives: readonly [number, string];
    readonly takes: readonly [number, string];
    readonly stock: number;
}

function makeTrade({ owner, x, gives, takes, stock }: Offer): Trade {
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: { type: takes[1], name: '', amount: takes[0] },
            stock,
        },
        { shopOwner: owner, location: `${x}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

// Ann sells 32 iron for 1 emerald, Ben pays 1 diamond for 64 iron, Cy pays 12 emeralds for 1 diamond
const annSellsIron = (stock = 10, x = 0): Trade => makeTrade({ x, stock, owner: 'Ann', gives: [32, 'IRON_INGOT'], takes: [1, 'EMERALD'] });
const benBuysIron = (stock = 5): Trade => makeTrade({ stock, owner: 'Ben', x: 300, gives: [1, 'DIAMOND'], takes: [64, 'IRON_INGOT'] });
const cyBuysDiamond = (): Trade => makeTrade({ owner: 'Cy', x: 600, stock: 5, gives: [12, 'EMERALD'], takes: [1, 'DIAMOND'] });
// Pays 2 emeralds for 16 iron
const buysIron = (owner: string): Trade => makeTrade({ owner, x: 900, stock: 20, gives: [2, 'EMERALD'], takes: [16, 'IRON_INGOT'] });
const isBens = (trade: Trade): boolean => trade.shopOwner === 'Ben';

const VALUES: Readonly<Record<string, number | undefined>> = { 'Emerald': 1, 'Diamond': 10, 'Iron ingot': 1 / 16 };
/** What shops pay in emeralds: a diamond sells for 9 */
const CASH: Readonly<Record<string, number | undefined>> = { Emerald: 1, Diamond: 9 };

function options(start: ChainSearchOptions['start'], extra: Partial<ChainSearchOptions> = {}): ChainSearchOptions {
    return { start, blockConversions: CONVERSIONS, getValue: name => VALUES[name], getCashValue: name => CASH[name], ...extra };
}

function search(trades: readonly Trade[], searchOptions: ChainSearchOptions): readonly ChainSearchStep[] {
    return [...searchChains(trades, searchOptions)];
}

function bestChains(trades: readonly Trade[], searchOptions: ChainSearchOptions): ChainSearchStep['chains'] {
    return search(trades, searchOptions).at(-1)?.chains ?? [];
}

const CONVERSIONS: Readonly<BlockConversions> = {};

describe('searchChains', () => {
    test('goes through other currencies, and keeps the longer chain when its extra trade gains more than it costs', () => {
        const [chain, ...rest] = bestChains([annSellsIron(), benBuysIron(), cyBuysDiamond()], options({ name: 'Emerald', amount: 10 }));
        expect(rest).toEqual([]);
        expect(chain).toMatchObject({ end: { name: 'Emerald', amount: 60 }, profit: 50, distance: 600, leftovers: [] });
        expect(chain?.legs.map(leg => [leg.trade.shopOwner, leg.uses, leg.gain])).toEqual([
            ['Ann', 10, undefined],
            ['Ben', 5, 35],
            ['Cy', 5, 50],
        ]);
    });

    test('needs only what the first trade spends, and lists but does not count leftover goods', () => {
        const annSells33 = makeTrade({ owner: 'Ann', x: 0, stock: 10, gives: [33, 'IRON_INGOT'], takes: [1, 'EMERALD'] });
        const [chain] = bestChains([annSells33, benBuysIron(), cyBuysDiamond()], options({ name: 'Emerald', amount: 13 }));
        expect(chain).toMatchObject({ start: { name: 'Emerald', amount: 10 }, startValue: 10, profit: 50, leftovers: [{ name: 'Iron ingot', amount: 10 }] });
    });

    test('counts the unspent start, but not the start item bought again later', () => {
        // 64 iron → 1 diamond → 150 iron → 3 diamonds, 50 iron left that no shop pays emeralds for
        const trades = [
            makeTrade({ owner: 'Dan', x: 0, stock: 1, gives: [1, 'DIAMOND'], takes: [64, 'IRON_INGOT'] }),
            makeTrade({ owner: 'Eve', x: 300, stock: 1, gives: [150, 'IRON_INGOT'], takes: [1, 'DIAMOND'] }),
            makeTrade({ owner: 'Fay', x: 600, stock: 1, gives: [3, 'DIAMOND'], takes: [100, 'IRON_INGOT'] }),
        ];
        const [chain] = bestChains(trades, options({ name: 'Iron ingot', amount: 64 }));
        expect(chain).toMatchObject({ profit: 23, leftovers: [{ name: 'Iron ingot', amount: 50 }] });
    });

    test('skips hidden shops and trades out of stock', () => {
        expect(bestChains([annSellsIron(), benBuysIron(), cyBuysDiamond()], options({ name: 'Emerald', amount: 10 }, { isHidden: isBens }))).toEqual([]);
        expect(bestChains([annSellsIron(), benBuysIron(0), cyBuysDiamond()], options({ name: 'Emerald', amount: 10 }))).toEqual([]);
    });

    test('never sells straight back to the owner it just bought from', () => {
        expect(bestChains([annSellsIron(), buysIron('Ann')], options({ name: 'Emerald', amount: 10 }))).toEqual([]);
        expect(bestChains([annSellsIron(), buysIron('Dan')], options({ name: 'Emerald', amount: 10 }))).toMatchObject([{ profit: 30 }]);
    });

    test('lists a chain through twin shops of one owner once', () => {
        const trades = [annSellsIron(10, 0), annSellsIron(10, 50), benBuysIron(), cyBuysDiamond()];
        expect(bestChains(trades, options({ name: 'Emerald', amount: 10 }))).toHaveLength(1);
    });

    test('keeps the shorter chain when the extra trade gains less than it costs', () => {
        // ×4.5 in 2 trades beats ×6 in 3 when each trade costs half the value
        const [chain] = bestChains([annSellsIron(), benBuysIron(), cyBuysDiamond()], options({ name: 'Emerald', amount: 10 }, { tradeCost: 0.5 }));
        expect(chain).toMatchObject({ end: { name: 'Diamond', amount: 5 }, profit: 35 });
    });

    test('stops once the best chain has not changed for a few trades, even with trades left', () => {
        // Six owners swap sand for emeralds and back at no gain: endless trades, none better
        const treadmill = [1, 2, 3, 4, 5, 6].flatMap(index => [
            makeTrade({ owner: `Sand${index}`, x: index, stock: 99, gives: [1, 'SAND'], takes: [1, 'EMERALD'] }),
            makeTrade({ owner: `Cash${index}`, x: index, stock: 99, gives: [1, 'EMERALD'], takes: [1, 'SAND'] }),
        ]);
        const steps = search([annSellsIron(), benBuysIron(), cyBuysDiamond(), ...treadmill], options({ name: 'Emerald', amount: 10 }));
        expect(steps.at(-1)).toMatchObject({ legs: 7, done: true });
        expect(steps.at(-1)?.chains[0]?.profit).toBe(50);
    });

    test('reports each leg searched and stops when no trade can follow', () => {
        const steps = search([annSellsIron(), benBuysIron(), cyBuysDiamond()], options({ name: 'Emerald', amount: 10 }, { maxLegs: 5 }));
        expect(steps.map(step => [step.legs, step.maxLegs, step.done])).toEqual([[1, 5, false], [2, 5, false], [3, 5, false], [4, 5, true]]);
        expect(steps[1]?.chains.map(chain => chain.profit)).toEqual([35]);
    });

    test('finds nothing for a start without a value', () => {
        expect(search([annSellsIron()], options({ name: 'Dirt', amount: 64 }))).toEqual([{ legs: 0, maxLegs: 20, chains: [], done: true }]);
    });
});
