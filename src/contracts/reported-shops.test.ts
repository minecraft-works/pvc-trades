import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import { type ReportedShop, ReportedShopSchema } from './reported-shops.js';

const SHOP = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-shop.json', import.meta.url), 'utf8')) as ReportedShop;
const [TRADE] = SHOP.trades;
const ITEM = { type: 'PAPER', amount: 1 };

const many = (count: number): Record<string, number> => Object.fromEntries(Array.from({ length: count }, (_unused, index) => [`minecraft:e${String(index)}`, 1]));
const accepts = (shop: unknown): boolean => v.safeParse(ReportedShopSchema, shop).success;
const withResult = (result: unknown): unknown => ({ ...SHOP, trades: [{ costs: [ITEM], result }] });

describe('ReportedShopSchema', () => {
    test('trims the name tag, and an item without a name has an empty one', () => {
        const parsed = v.safeParse(ReportedShopSchema, { ...SHOP, name: ' Megatron ', trades: [{ costs: [ITEM], result: ITEM }] });
        expect(parsed.output).toMatchObject({ name: 'Megatron', trades: [{ costs: [{ name: '' }], result: { name: '' } }] });
        expect(accepts({ ...SHOP, name: '  ' })).toBe(false);
    });

    test('a shop has 1 to 64 trades of 1 or 2 costs', () => {
        expect(accepts({ ...SHOP, trades: Array.from({ length: SYNC_LIMITS.MAX_SHOP_TRADES }, () => TRADE) })).toBe(true);
        expect(accepts({ ...SHOP, trades: Array.from({ length: SYNC_LIMITS.MAX_SHOP_TRADES + 1 }, () => TRADE) })).toBe(false);
        expect(accepts({ ...SHOP, trades: [] })).toBe(false);
        expect(accepts({ ...SHOP, trades: [{ costs: [ITEM, ITEM, ITEM], result: ITEM }] })).toBe(false);
    });

    test('an item is written as the feed writes it: a capitalised id, 1 to 999 of it', () => {
        expect(accepts(withResult({ type: 'DIAMOND_BLOCK', amount: 999 }))).toBe(true);
        expect(accepts(withResult({ type: 'minecraft:paper', amount: 1 }))).toBe(false);
        expect(accepts(withResult({ ...ITEM, amount: 0 }))).toBe(false);
        expect(accepts(withResult({ ...ITEM, amount: 1000 }))).toBe(false);
    });

    test('lore has at most 16 lines of 256 characters', () => {
        expect(accepts(withResult({ ...ITEM, lore: Array.from({ length: 16 }, () => 'l'.repeat(256)) }))).toBe(true);
        expect(accepts(withResult({ ...ITEM, lore: Array.from({ length: 17 }, () => 'l') }))).toBe(false);
        expect(accepts(withResult({ ...ITEM, lore: ['l'.repeat(257)] }))).toBe(false);
    });

    test('enchantments are namespaced ids with levels 1 to 255, at most 16', () => {
        expect(accepts(withResult({ ...ITEM, enchant: many(16) }))).toBe(true);
        expect(accepts(withResult({ ...ITEM, enchant: many(17) }))).toBe(false);
        expect(accepts(withResult({ ...ITEM, enchant: { efficiency: 1 } }))).toBe(false);
        expect(accepts(withResult({ ...ITEM, enchant: { 'minecraft:efficiency': 256 } }))).toBe(false);
    });

    test('the place is a block in a known world', () => {
        expect(accepts({ ...SHOP, world: 'the_end', y: 320 })).toBe(true);
        expect(accepts({ ...SHOP, world: 'world_nether' })).toBe(false);
        expect(accepts({ ...SHOP, x: 0.5 })).toBe(false);
    });
});
