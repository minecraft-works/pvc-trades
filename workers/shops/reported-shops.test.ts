import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import type { ReportedShop } from '../../src/contracts/reported-shops.js';
import type { KvStore } from './kv-store.js';
import {
    addReportedShop,
    getReportedShops,
    MAX_REPORTED_SHOPS,
    mergeReportedShops,
    REPORTED_SHOP_TTL_MS,
    REPORTED_SHOPS_KV_KEY,
    resetReportedShops,
    type StoredReportedShop,
    withoutPlayerShopPlaces,
} from './reported-shops.js';

/** The protocol's example: Megatron, two trades of inactivity tickets and playtime certificates */
const MEGATRON = JSON.parse(readFileSync(new URL('../../docs/sync-protocol/examples/http-shop.json', import.meta.url), 'utf8')) as ReportedShop;
const DAY_MS = 24 * 3_600_000;
const NOW = 1000 * DAY_MS;

const item = (type: string, amount: number, extra: object = {}): object => ({ name: '', enchant: {}, ...extra, type, amount });

function mapperShop(location: string, recipes: object[]): object {
    return { shopName: 'Bimbus', shopOwner: 'Server Admins', world: 'World', location, recipes };
}

function memoryKv(shops: readonly StoredReportedShop[]): KvStore & { reads: number } {
    const kv = {
        reads: 0,
        get: (key: string) => {
            kv.reads += 1;
            return Promise.resolve(key === REPORTED_SHOPS_KV_KEY ? JSON.stringify({ shops }) : undefined);
        },
        put: () => Promise.resolve(),
    };
    return kv;
}

describe('mergeReportedShops', () => {
    test('adds a shop at a place the mapper does not know as an admin shop, in the feed\'s format', () => {
        const [shop] = mergeReportedShops([], [{ ...MEGATRON, at: NOW }]);

        expect(shop).toMatchObject({ shopName: 'Megatron', shopOwner: 'Server Admins', location: '-356, 99, 54', world: 'World', reportedAt: NOW });
        expect(shop).toMatchObject({
            recipes: [
                { item1: { type: 'PAPER', name: 'Inactivity Ticket', amount: 64 }, resultItem: { type: 'BOOK', name: 'Playtime Certificate', amount: 1 }, stock: 93_313 },
                { item1: { type: 'BOOK', amount: 1 }, resultItem: { type: 'PAPER', amount: 8 } },
            ],
        });
    });

    test('names the Nether and the End as the feed does, and keeps a second cost', () => {
        const nether: StoredReportedShop = {
            name: 'Tonio', x: 5, y: 77, z: 2, world: 'the_nether', at: NOW,
            trades: [{ costs: [{ type: 'DIAMOND', name: '', amount: 2 }, { type: 'BOOK', name: '', amount: 1 }], result: { type: 'ENCHANTED_BOOK', name: '', amount: 1 } }],
        };

        const [shop] = mergeReportedShops([], [nether, { ...nether, x: 900, world: 'the_end' }]);
        const end = mergeReportedShops([], [{ ...nether, world: 'the_end' }])[0];

        expect(shop).toMatchObject({ world: 'World_nether', recipes: [{ item2: { type: 'BOOK', amount: 1, enchant: {} } }] });
        expect(end).toMatchObject({ world: 'World_the_end' });
    });

    test('at the mapper\'s place a report only adds the trades the mapper lacks, so the mapper\'s stay as they are', () => {
        const mapperTicket = { item1: item('PAPER', 64, { name: 'Inactivity Ticket', lore: ['§5old wording'], enchant: { 'minecraft:efficiency': 1 } }), resultItem: item('BOOK', 1, { name: 'Playtime Certificate', enchant: { 'minecraft:efficiency': 1 } }), stock: 93_313 };
        const notSeen = { item1: item('DIAMOND', 1), resultItem: item('DIRT', 64), stock: 93_313 };
        const mapper = [mapperShop('-355.0, 98.0, 54.0', [mapperTicket, notSeen]), mapperShop('-187.0, 109.0, 122.0', [notSeen])];

        const [merged, untouched] = mergeReportedShops(mapper, [{ ...MEGATRON, at: NOW }]);

        expect(merged).toMatchObject({ shopName: 'Bimbus', location: '-355.0, 98.0, 54.0', reportedAt: NOW });
        const recipes = (merged as { recipes: object[] }).recipes;
        expect(recipes).toHaveLength(3);
        expect(recipes[0]).toBe(mapperTicket);
        expect(recipes[1]).toBe(notSeen);
        expect(recipes[2]).toMatchObject({ item1: { type: 'BOOK' }, resultItem: { type: 'PAPER', amount: 8 } });
        expect(untouched).toBe(mapper[1]);
    });

    test('leaves the mapper\'s shops alone when nothing was reported near them', () => {
        const mapper = [mapperShop('-352.0, 99.0, 54.0', [])];

        const merged = mergeReportedShops(mapper, [{ ...MEGATRON, at: NOW }]);

        expect(merged[0]).toBe(mapper[0]);
        expect(merged).toHaveLength(2);
    });
});

describe('withoutPlayerShopPlaces', () => {
    test('leaves out a reported shop where a player has a shop, and keeps the mapper\'s shops', () => {
        const admin = mergeReportedShops([mapperShop('-187.0, 109.0, 122.0', [])], [{ ...MEGATRON, at: NOW }, { ...MEGATRON, x: 800, at: NOW }]);
        const players = [{ shopOwner: '5thGearDrifting', location: '-355.0, 99.0, 54.0', world: 'World', recipes: [] }, 'not a shop'];

        const kept = withoutPlayerShopPlaces(admin, players);

        expect(kept.map(shop => String(Reflect.get(shop, 'location')))).toEqual(['-187.0, 109.0, 122.0', '800, 99, 54']);
    });
});

describe('addReportedShop', () => {
    test('replaces the report of the same place', () => {
        const before: StoredReportedShop = { ...MEGATRON, name: 'Old name', at: NOW - DAY_MS };

        const { shops, changed } = addReportedShop([before], { ...MEGATRON, x: MEGATRON.x + 1 }, NOW);

        expect(changed).toBe(true);
        expect(shops).toEqual([{ ...MEGATRON, x: MEGATRON.x + 1, at: NOW }]);
    });

    test('does not store a repeat of a recent report again, but does after a day', () => {
        const recent: StoredReportedShop = { ...MEGATRON, at: NOW - 1000 };

        expect(addReportedShop([recent], MEGATRON, NOW).changed).toBe(false);
        expect(addReportedShop([recent], MEGATRON, NOW + DAY_MS).changed).toBe(true);
    });

    test('drops expired reports and keeps the most recently seen when full', () => {
        const expired: StoredReportedShop = { ...MEGATRON, x: 5000, at: NOW - REPORTED_SHOP_TTL_MS };
        const full = Array.from({ length: MAX_REPORTED_SHOPS }, (_, index): StoredReportedShop => ({ ...MEGATRON, x: index * 10, at: NOW - index }));

        expect(addReportedShop([expired], MEGATRON, NOW).shops).toEqual([{ ...MEGATRON, at: NOW }]);
        const { shops } = addReportedShop(full, { ...MEGATRON, x: -9000 }, NOW + 1);
        expect(shops).toHaveLength(MAX_REPORTED_SHOPS);
        expect(shops[0]?.x).toBe(-9000);
        expect(shops.some(shop => shop.x === (MAX_REPORTED_SHOPS - 1) * 10)).toBe(false);
    });
});

describe('getReportedShops', () => {
    test('reads KV at most once a minute, leaves out expired reports and keeps the same array while nothing changed', async () => {
        resetReportedShops();
        const kv = memoryKv([{ ...MEGATRON, at: NOW }, { ...MEGATRON, x: 0, at: NOW - REPORTED_SHOP_TTL_MS }]);

        const first = await getReportedShops(kv, NOW);
        const again = await getReportedShops(kv, NOW + 30_000);
        const reread = await getReportedShops(kv, NOW + 61_000);

        expect(first).toHaveLength(1);
        expect(again).toBe(first);
        expect(reread).toBe(first);
        expect(kv.reads).toBe(2);
    });

    test('has none without KV or with a corrupt value', async () => {
        resetReportedShops();
        expect(await getReportedShops(undefined, NOW)).toEqual([]);
        const corrupt: KvStore = { get: () => Promise.resolve('not json'), put: () => Promise.resolve() };
        expect(await getReportedShops(corrupt, NOW)).toEqual([]);
    });
});
