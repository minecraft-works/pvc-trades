import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { createChainLookups, findStartCurrencies } from './chain-lookups.js';
import type { Quote } from './currency-graph.js';

const BB_COIN = { type: 'END_CRYSTAL', name: 'BB Coin', enchant: { 'minecraft:loyalty': 10 } };
const FAKE_COIN = { type: 'END_CRYSTAL', name: 'BB Coin' };

function makeTrade(gives: Readonly<Item>, takes: Readonly<Item>): Trade {
    return processTrade({ stock: 5, resultItem: gives, item1: takes }, { shopOwner: 'Ann', location: '0.0, 64.0, 0.0', world: 'World', recipes: [] }, []);
}

function quote(sell: number | undefined): Quote {
    return { sell, buy: undefined, mid: sell ?? 1, via: [], crossed: false };
}

const CONVERSIONS: Readonly<BlockConversions> = { 'diamond block': { base: 'diamond', multiplier: 9 } };

describe('createChainLookups', () => {
    const lookups = createChainLookups({
        currencies: { currencies: ['Diamond'], quote: name => (name.toLowerCase() === 'diamond' ? quote(144) : undefined) },
        getValue: name => ({ Diamond: 160, Emerald: 1, Dirt: 0.1 } as Record<string, number | undefined>)[name],
    });

    test('counts currencies at what shops pay for them, emeralds as 1, and nothing else', () => {
        expect([lookups.getCashValue('diamond'), lookups.getCashValue('Emerald'), lookups.getCashValue('Dirt')]).toEqual([144, 1, undefined]);
        expect([lookups.isCurrency('Emerald'), lookups.isCurrency('Dirt')]).toEqual([true, false]);
        expect([lookups.getValue('Dirt'), lookups.diamondValue]).toEqual([0.1, 160]);
    });
});

describe('findStartCurrencies', () => {
    const priced = new Set(['Diamond', 'Emerald', 'Bb coin [loyalty 10]']);
    const getValue = (name: string): number | undefined => (priced.has(name) ? 1 : undefined);

    test('names each start currency once, as the priced token, in the start list order', () => {
        const trades = [
            makeTrade({ ...BB_COIN, amount: 8 }, { type: 'DIAMOND_BLOCK', name: '', amount: 1 }),
            makeTrade({ ...FAKE_COIN, amount: 1 }, { type: 'EMERALD', name: '', amount: 1 }),
            makeTrade({ ...FAKE_COIN, amount: 2 }, { type: 'EMERALD', name: '', amount: 1 }),
            makeTrade({ type: 'GOLD_INGOT', name: '', amount: 1 }, { type: 'EMERALD', name: '', amount: 1 }),
        ];
        expect(findStartCurrencies(trades, getValue, CONVERSIONS)).toEqual(['Diamond', 'Emerald', 'Bb coin [loyalty 10]']);
    });
});
