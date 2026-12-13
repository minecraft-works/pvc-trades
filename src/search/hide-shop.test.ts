import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { createTrade } from '../test-fixtures.js';
import { createHiddenShopMatcher } from './hidden-shops.js';
import { describeHiddenShop, ownerToHide, shopToHide } from './hide-shop.js';

const annsShop = { ...createTrade(1, 9, 'Diamond', 5), x: 10, y: 64, z: -20, shopOwner: 'Ann', shopName: 'Gems' };

describe('shopToHide', () => {
    test('records the shop by its place, with its name and owner', () => {
        const entry = shopToHide(annsShop);
        expect(entry).toEqual({ kind: 'shop', owner: 'Ann', place: '10,64,-20,overworld', name: 'Gems' });
        expect(createHiddenShopMatcher([entry])(annsShop)).toBe(true);
        expect(createHiddenShopMatcher([entry])({ ...annsShop, x: 11 })).toBe(false);
    });

    test('names a shop without a name by its place', () => {
        expect(shopToHide({ ...annsShop, shopName: undefined, shopOwner: undefined })).toMatchObject({ owner: '', name: 'Shop at 10, 64, -20' });
    });
});

describe('ownerToHide', () => {
    test('records the owner, when the trade has one', () => {
        expect(ownerToHide(annsShop)).toEqual({ kind: 'owner', owner: 'Ann' });
        expect(ownerToHide({ shopOwner: undefined })).toBeUndefined();
    });
});

describe('describeHiddenShop', () => {
    test('names owners, the admin shops and shops for the menu and the toast', () => {
        expect(describeHiddenShop({ kind: 'owner', owner: 'Ann' })).toBe('all shops of Ann');
        expect(describeHiddenShop({ kind: 'owner', owner: ADMIN_SHOP_OWNER })).toBe('Admin shops');
        expect(describeHiddenShop(shopToHide(annsShop))).toBe('Gems by Ann');
        expect(describeHiddenShop({ kind: 'shop', owner: '', place: '1,2,3,overworld', name: 'Shop at 1, 2, 3' })).toBe('Shop at 1, 2, 3');
    });
});
