import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { ShopDataSchema } from './shop-data-schema.js';

const recipe = { resultItem: { type: 'DIAMOND', amount: 1 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 8 }, stock: 5 };
const shop = { shopOwner: 'Ann', location: '100.0, 64.0, 0.0', world: 'world', recipes: [recipe] };

/**
 * The shop without one of its fields
 * @param field - Field to leave out
 * @returns Shop in data.json shape
 */
const shopWithout = (field: string): object => Object.fromEntries(Object.entries(shop).filter(([key]) => key !== field));

/**
 * Shop data whose one trade gets this result item
 * @param resultItem - The item
 * @returns Feed in data.json shape
 */
const withResultItem = (resultItem: object): unknown => ({ data: [{ ...shop, recipes: [{ ...recipe, resultItem }] }] });

describe('ShopDataSchema', () => {
    test('accepts the feed, keeping fields it does not know and defaulting item names', () => {
        const parsed = v.safeParse(ShopDataSchema, { data: [{ ...shop, shopId: 7, recipes: [{ ...recipe, uses: 3 }] }] });

        expect(parsed.success).toBe(true);
        const output = parsed.success ? parsed.output.data[0] : undefined;
        expect(output).toMatchObject({ shopId: 7, recipes: [{ uses: 3, resultItem: { type: 'DIAMOND', name: '' } }] });
    });

    test('accepts shops without a name or owner, and a second cost item', () => {
        const twoItems = { ...recipe, item2: { type: 'DIAMOND', amount: 2 } };
        expect(v.safeParse(ShopDataSchema, { data: [{ ...shopWithout('shopOwner'), recipes: [twoItems] }] }).success).toBe(true);
    });

    test('rejects shops without a location or world, and recipes that are not a list', () => {
        expect(v.safeParse(ShopDataSchema, { data: [shopWithout('location')] }).success).toBe(false);
        expect(v.safeParse(ShopDataSchema, { data: [shopWithout('world')] }).success).toBe(false);
        expect(v.safeParse(ShopDataSchema, { data: [{ ...shop, recipes: 'none' }] }).success).toBe(false);
        expect(v.safeParse(ShopDataSchema, { data: [{ ...shop, recipes: [{ ...recipe, stock: '5' }] }] }).success).toBe(false);
        expect(v.safeParse(ShopDataSchema, { shops: [] }).success).toBe(false);
    });

    test('rejects items without a type or amount', () => {
        expect(v.safeParse(ShopDataSchema, withResultItem({ name: 'Diamond', amount: 1 })).success).toBe(false);
        expect(v.safeParse(ShopDataSchema, withResultItem({ type: 'DIAMOND' })).success).toBe(false);
    });
});
