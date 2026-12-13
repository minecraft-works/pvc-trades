import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from './constants/game.js';
import { processTrade } from './library.js';
import { describeTradeLine, formatTradeLine, joinTradeLine } from './trade-line.js';
import type { Item, Trade } from './types.js';

interface Offer {
    readonly gives: Item;
    readonly takes: Item;
    readonly takesToo?: Item;
    readonly owner?: string;
    readonly world?: string;
}

const item = (amount: number, type: string, extra: Partial<Item> = {}): Item => ({ type, name: '', amount, ...extra });

function makeTrade({ gives, takes, takesToo, owner = 'Ann', world = 'World' }: Offer): Trade {
    return processTrade(
        { resultItem: gives, item1: takes, stock: 5, ...(takesToo && { item2: takesToo }) },
        { shopName: 'Shop', location: '10.0, 64.0, 20.0', recipes: [], shopOwner: owner, world },
        [],
    );
}

describe('describeTradeLine', () => {
    test('tells what you give, then what you get', () => {
        const trade = makeTrade({ gives: item(1, 'ELYTRA'), takes: item(12, 'DIAMOND_BLOCK') });
        expect(describeTradeLine(trade)).toEqual({ give: '12× Diamond block', get: '1× Elytra' });
        expect(formatTradeLine(trade)).toBe('12× Diamond block → 1× Elytra');
    });

    test('multiplies both sides by the times the trade is made', () => {
        const bank = makeTrade({ gives: item(1, 'DIAMOND'), takes: item(16, 'EMERALD_BLOCK') });
        expect(formatTradeLine(bank, { times: 108 })).toBe('1728× Emerald block → 108× Diamond');
    });

    test('names a filled shulker box by its contents, on either side', () => {
        const lore = Array.from({ length: 27 }, () => '- 64x EMERALD_BLOCK');
        const shulker = makeTrade({ gives: item(1, 'LIME_SHULKER_BOX', { name: 'Nestor\'s Emeralds', lore }), takes: item(8, 'DIAMOND_BLOCK') });
        expect(formatTradeLine(shulker)).toBe('8× Diamond block → 1728× Emerald block');
        const paidWithShulker = makeTrade({ gives: item(2, 'BEACON'), takes: item(1, 'SHULKER_BOX', { lore: Array.from({ length: 27 }, () => '- 64x COBBLESTONE') }) });
        expect(formatTradeLine(paidWithShulker)).toBe('1728× Cobblestone → 2× Beacon');
    });

    test('shows a renamed item as its type with the seller\'s name', () => {
        const fake = makeTrade({ gives: item(1, 'DIRT', { name: 'Diamond' }), takes: item(1, 'EMERALD') });
        expect(formatTradeLine(fake)).toBe('1× Emerald → 1× Dirt “Diamond”');
    });

    test('leaves the enchantments to the badge after the item', () => {
        const elytra = makeTrade({ gives: item(1, 'ELYTRA', { enchant: { 'minecraft:mending': 1 } }), takes: item(12, 'DIAMOND_BLOCK') });
        expect(describeTradeLine(elytra).get).toBe('1× Elytra');
    });

    test('joins two cost items with "+"', () => {
        const book = makeTrade({ gives: item(1, 'ENCHANTED_BOOK'), takes: item(12, 'DIAMOND'), takesToo: item(1, 'BOOK') });
        expect(formatTradeLine(book)).toBe('12× Diamond + 1× Book → 1× Enchanted book');
        expect(formatTradeLine(book, { times: 2 })).toBe('24× Diamond + 2× Book → 2× Enchanted book');
    });

    test('reads the same for an admin shop and in the Nether', () => {
        const plain = makeTrade({ gives: item(64, 'COBBLESTONE'), takes: item(1, 'EMERALD') });
        const admin = makeTrade({ gives: item(64, 'COBBLESTONE'), takes: item(1, 'EMERALD'), owner: ADMIN_SHOP_OWNER });
        const nether = makeTrade({ gives: item(64, 'COBBLESTONE'), takes: item(1, 'EMERALD'), world: 'World_nether' });
        expect(formatTradeLine(admin)).toBe(formatTradeLine(plain));
        expect(formatTradeLine(nether)).toBe('1× Emerald → 64× Cobblestone');
    });

    test('shows the result a search found instead, when given', () => {
        const trade = makeTrade({ gives: item(1, 'SHULKER_BOX', { lore: ['- 64x SAND', '- 64x COBBLESTONE'] }), takes: item(3, 'EMERALD') });
        expect(formatTradeLine(trade, { get: { amount: 64, name: 'Sand' } })).toBe('3× Emerald → 64× Sand');
    });
});

describe('joinTradeLine', () => {
    test('puts the arrow between the sides', () => {
        expect(joinTradeLine('7 Diamond block', '1,728 Emerald block')).toBe('7 Diamond block → 1,728 Emerald block');
    });
});
