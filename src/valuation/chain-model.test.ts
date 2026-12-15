import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { buildChainGraph, type ChainLeg, getChainDistance } from './chain-model.js';

interface Offer {
    readonly owner: string;
    readonly x: number;
    readonly gives: readonly [number, string];
    readonly takes: readonly [number, string];
    readonly stock?: number;
    readonly world?: string;
    readonly also?: readonly [number, string];
}

function makeTrade({ owner, x, gives, takes, stock = 5, world = 'World', also }: Offer): Trade {
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: { type: takes[1], name: '', amount: takes[0] },
            ...(also && { item2: { type: also[1], name: '', amount: also[0] } }),
            stock,
        },
        { world, shopOwner: owner, location: `${x}.0, 64.0, 0.0`, recipes: [] },
        []
    );
}

const leg = (trade: Trade): ChainLeg => ({ trade, uses: 1, paid: { name: 'A', amount: 1 }, got: { name: 'B', amount: 1 }, gain: undefined });

const CONVERSIONS: Readonly<BlockConversions> = {};

describe('buildChainGraph', () => {
    test('keys the trades by what they take, in the order given', () => {
        const ironForEmerald = makeTrade({ owner: 'Ann', x: 0, gives: [32, 'IRON_INGOT'], takes: [1, 'EMERALD'] });
        const diamondForEmerald = makeTrade({ owner: 'Ben', x: 0, gives: [1, 'DIAMOND'], takes: [9, 'EMERALD'] });
        const emeraldForDiamond = makeTrade({ owner: 'Cy', x: 0, gives: [12, 'EMERALD'], takes: [1, 'DIAMOND'] });
        const graph = buildChainGraph([ironForEmerald, emeraldForDiamond, diamondForEmerald], CONVERSIONS, undefined);
        expect([...graph.keys()]).toEqual(['emerald', 'diamond']);
        expect(graph.get('emerald')?.map(edge => edge.trade)).toEqual([ironForEmerald, diamondForEmerald]);
        expect(graph.get('diamond')?.[0]?.lot).toMatchObject({ costName: 'Diamond', costAmount: 1, resultName: 'Emerald', resultAmount: 12 });
    });

    test('leaves out trades that cannot be a leg', () => {
        const trades = [
            makeTrade({ owner: 'Out', x: 0, stock: 0, gives: [1, 'DIAMOND'], takes: [9, 'EMERALD'] }),
            makeTrade({ owner: 'Hid', x: 0, gives: [1, 'DIAMOND'], takes: [9, 'EMERALD'] }),
            makeTrade({ owner: 'Two', x: 0, gives: [1, 'DIAMOND'], takes: [9, 'EMERALD'], also: [1, 'BOOK'] }),
            makeTrade({ owner: 'Same', x: 0, gives: [2, 'EMERALD'], takes: [1, 'EMERALD'] }),
            makeTrade({ owner: 'Potion', x: 0, gives: [1, 'POTION'], takes: [1, 'EMERALD'] }),
        ];
        expect(buildChainGraph(trades, CONVERSIONS, trade => trade.shopOwner === 'Hid').size).toBe(0);
    });
});

describe('getChainDistance', () => {
    test('adds up the walks between the shops, a Nether walk as its overworld distance', () => {
        const legs = [
            makeTrade({ owner: 'Ann', x: 0, gives: [1, 'DIAMOND'], takes: [9, 'EMERALD'] }),
            makeTrade({ owner: 'Ben', x: 300, gives: [1, 'DIAMOND'], takes: [9, 'EMERALD'] }),
            makeTrade({ owner: 'Cy', x: 100, gives: [1, 'DIAMOND'], takes: [9, 'EMERALD'], world: 'World_nether' }),
        ].map(trade => leg(trade));
        expect(getChainDistance(legs.slice(0, 1))).toBe(0);
        expect(getChainDistance(legs)).toBe(300 + 500);
    });
});
