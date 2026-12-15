/**
 * Unit tests for search/hidden-shops.ts
 */

import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { createHiddenShopMatcher, hiddenShopKey, parseHiddenShop } from './hidden-shops.js';
import { describeHiddenShop, ownerToHide, shopToHide } from './hide-shop.js';

const at = (x: number, owner: string, shopName?: string): Trade => ({ ...createTrade(1, 1, 'Sand', 5), x, shopOwner: owner, shopName });

describe('hidden shops', () => {
    const vendor = at(10, 'Ann', 'Vendor');
    const secondVendor = at(20, 'Ann', 'Vendor');
    const ben = at(30, 'Ben');

    test('hiding a shop hides its place only, even when the owner has another shop of that name', () => {
        const isHidden = createHiddenShopMatcher([shopToHide(vendor)]);
        expect([vendor, secondVendor, ben].map(trade => isHidden(trade))).toEqual([true, false, false]);
    });

    test('hiding an owner hides all their shops, whatever the case of the name', () => {
        const owner = ownerToHide({ shopOwner: 'ANN' });
        expect(owner).toBeDefined();
        const isHidden = createHiddenShopMatcher(owner ? [owner] : []);
        expect([vendor, secondVendor, ben].map(trade => isHidden(trade))).toEqual([true, true, false]);
        expect(ownerToHide({ shopOwner: undefined })).toBeUndefined();
    });

    test('nothing hidden hides nothing', () => {
        expect(createHiddenShopMatcher([])(vendor)).toBe(false);
    });

    test('the same shop or owner has one key', () => {
        expect(hiddenShopKey(shopToHide(vendor))).toBe(hiddenShopKey(shopToHide({ ...vendor, shopName: 'Renamed' })));
        expect(hiddenShopKey({ kind: 'owner', owner: 'Ann' })).toBe(hiddenShopKey({ kind: 'owner', owner: 'ann' }));
        expect(hiddenShopKey(shopToHide(vendor))).not.toBe(hiddenShopKey(shopToHide(secondVendor)));
    });

    test('reads back what it stored, and nothing else', () => {
        const shop = shopToHide(vendor);
        expect(parseHiddenShop(structuredClone(shop))).toEqual(shop);
        expect(parseHiddenShop({ kind: 'owner', owner: 'Ann' })).toEqual({ kind: 'owner', owner: 'Ann' });
        expect(parseHiddenShop({ owner: '' })).toBeUndefined();
        expect(parseHiddenShop({ place: '1,2,3,world' })).toBeUndefined();
    });

    test('names a shop, a shop without a name, an owner and the admin shops', () => {
        expect(describeHiddenShop(shopToHide(vendor))).toBe('Vendor by Ann');
        expect(describeHiddenShop(shopToHide(ben))).toBe('Shop at 30, 0, 0 by Ben');
        expect(describeHiddenShop({ kind: 'owner', owner: 'Ann' })).toBe('all shops of Ann');
        expect(describeHiddenShop({ kind: 'owner', owner: ADMIN_SHOP_OWNER })).toBe('Admin shops');
    });
});
