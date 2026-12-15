import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Recipe, Shop, Trade } from '../types.js';
import { findTradesAt, summarizeOwner, summarizeShopAt } from './shop-summary.js';

function makeTrade(shop: Partial<Shop>, resultType = 'DIAMOND', stock = 5): Trade {
    const recipe: Recipe = {
        resultItem: { type: resultType, name: '', amount: 1 },
        item1: { type: 'EMERALD', name: '', amount: 4 },
        stock,
    };
    return processTrade(recipe, { location: '0.0, 64.0, 0.0', world: 'World', recipes: [], ...shop }, []);
}

const vendor = { shopName: 'End Item Vendor', shopOwner: '.player1', location: '-1087.0, 65.0, -7251.0' };
const bank = { shopName: 'The Bank', shopOwner: '.player1', location: '10.0, 64.0, 10.0' };

describe('summarizeShopAt', () => {
    const trades = [makeTrade(vendor, 'ELYTRA'), makeTrade(vendor, 'END_ROD'), makeTrade(vendor, 'DRAGON_HEAD', 0), makeTrade(bank)];

    test('describes the shop at a location and how many trades its filter shows', () => {
        // Rows hand over whole-block coordinates
        expect(summarizeShopAt(trades, { x: -1087, y: 65, z: -7251, world: 'World' })).toEqual({
            shopName: 'End Item Vendor',
            shopOwner: '.player1',
            filter: { owner: '.player1', shop: 'End Item Vendor' },
            tradeCount: 2,
        });
    });

    test('has no filter when the owner is unknown, and nothing for an empty spot', () => {
        expect(summarizeShopAt([makeTrade({})], { x: 0, y: 64, z: 0, world: 'World' })?.filter).toBeUndefined();
        expect(summarizeShopAt(trades, { x: 1, y: 2, z: 3, world: 'World' })).toBeUndefined();
    });
});

describe('summarizeOwner', () => {
    test('counts the in-stock trades across all shops of a player, ignoring case', () => {
        const trades = [makeTrade(vendor, 'ELYTRA'), makeTrade(bank), makeTrade(bank, 'END_ROD', 0), makeTrade({ shopOwner: 'Other' })];
        expect(summarizeOwner(trades, '.PLAYER1')).toEqual({
            shopName: undefined,
            shopOwner: '.player1',
            filter: { owner: '.PLAYER1' },
            tradeCount: 2,
        });
    });

    test('a player without shops has no summary; one whose shops are sold out has zero trades', () => {
        expect(summarizeOwner([makeTrade(vendor)], 'Nobody')).toBeUndefined();
        expect(summarizeOwner([makeTrade(vendor, 'ELYTRA', 0)], '.player1')?.tradeCount).toBe(0);
    });
});

describe('findTradesAt', () => {
    test('finds the trades at a block whatever the world is called, and nothing elsewhere', () => {
        const elytra = makeTrade(vendor, 'ELYTRA');
        const rod = makeTrade(vendor, 'END_ROD');
        const nether = makeTrade({ ...vendor, world: 'World_nether' });
        const trades = [elytra, makeTrade(bank), rod, nether];

        expect(findTradesAt(trades, { x: -1087, y: 65, z: -7251, world: 'overworld' })).toEqual([elytra, rod]);
        expect(findTradesAt(trades, { x: -1087, y: 64, z: -7251, world: 'overworld' })).toEqual([]);
        expect(findTradesAt(trades, { x: -1087, y: 65, z: -7251, world: 'the_nether' })).toEqual([nether]);
    });
});
