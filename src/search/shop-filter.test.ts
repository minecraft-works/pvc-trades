import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { processTrade } from '../library.js';
import type { Recipe, Shop, Trade } from '../types.js';
import {
    buildShopFilterHref,
    getRealStock,
    isAdminFilter,
    isAdminShop,
    matchesShopFilter,
    readShopFilter,
} from './shop-filter.js';

const BASE = 'https://example.test/pvc-trades/';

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

describe('matchesShopFilter', () => {
    test('an owner filter matches all of that owner\'s shops, ignoring case', () => {
        expect(matchesShopFilter(makeTrade(vendor), { owner: '.PLAYER1' })).toBe(true);
        expect(matchesShopFilter(makeTrade(bank), { owner: '.player1' })).toBe(true);
        expect(matchesShopFilter(makeTrade({ shopOwner: 'Other' }), { owner: '.player1' })).toBe(false);
    });

    test('a shop filter matches only that shop of the owner', () => {
        const filter = { owner: '.player1', shop: 'end item vendor' };
        expect(matchesShopFilter(makeTrade(vendor), filter)).toBe(true);
        expect(matchesShopFilter(makeTrade(bank), filter)).toBe(false);
        expect(matchesShopFilter(makeTrade({ shopName: 'End Item Vendor', shopOwner: 'Copycat' }), filter)).toBe(false);
    });

    test('trades without a known owner never match', () => {
        expect(matchesShopFilter(makeTrade({}), { owner: '.player1' })).toBe(false);
    });
});

describe('admin shops', () => {
    const adminTrade = makeTrade({ shopName: 'Bulk', shopOwner: ADMIN_SHOP_OWNER }, 'COBBLESTONE', 93_313);
    const playerTrade = makeTrade(vendor, 'ELYTRA', 4);

    test('are told apart from player shops by their owner, ignoring case', () => {
        expect(isAdminShop(adminTrade)).toBe(true);
        expect(isAdminShop({ shopOwner: ADMIN_SHOP_OWNER.toUpperCase() })).toBe(true);
        expect(isAdminShop(playerTrade)).toBe(false);
        expect(isAdminShop({ shopOwner: undefined })).toBe(false);
    });

    test('an admin filter is one on the admin owner, for all admin shops or one of them', () => {
        expect(isAdminFilter({ owner: ADMIN_SHOP_OWNER })).toBe(true);
        expect(isAdminFilter({ owner: ADMIN_SHOP_OWNER, shop: 'Bulk' })).toBe(true);
        expect(isAdminFilter({ owner: '.player1' })).toBe(false);
        expect(isAdminFilter(undefined)).toBe(false);
    });

    test('have no real stock to rank by (it is a placeholder for unlimited)', () => {
        expect(getRealStock(adminTrade)).toBeUndefined();
        expect(getRealStock(playerTrade)).toBe(4);
    });
});

describe('shop filter in the URL', () => {
    test('round-trips owner and shop while keeping other parameters', () => {
        const href = buildShopFilterHref(`${BASE}?buy=elytra#top`, { owner: '.player1', shop: 'End Item Vendor' });
        const url = new URL(href);
        expect(url.searchParams.get('buy')).toBe('elytra');
        expect(url.hash).toBe('#top');
        expect(readShopFilter(url.search)).toEqual({ owner: '.player1', shop: 'End Item Vendor' });
    });

    test('removing the filter gives a clean URL; a shop without owner is ignored', () => {
        expect(buildShopFilterHref(`${BASE}?owner=a&shop=b`, undefined)).toBe(BASE);
        expect(readShopFilter('?shop=Orphan')).toBeUndefined();
        expect(readShopFilter('?owner=Trader')).toEqual({ owner: 'Trader' });
    });
});
