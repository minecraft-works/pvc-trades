import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../../src/constants.js';
import { createTrade } from '../../src/test-fixtures.js';
import type { DeviationResult, Trade } from '../../src/types.js';
import { buildShopDeals, ShopDealsSchema } from './shop-deals.js';

const AT = 1_800_000_000;

function trade(overrides: Partial<Trade> = {}): Trade {
    return { ...createTrade(1, 14, 'Elytra', 3), shopOwner: 'Ann', x: 100, y: 64, z: 200, ...overrides };
}

function deviation(percent: number, judgement: Pick<DeviationResult, 'isGood' | 'basis'>): DeviationResult {
    return { percent, ...judgement, ratio: 1 + percent / 100, text: '' };
}

describe('buildShopDeals', () => {
    test('groups the tradable offers by shop, in the protocol\'s world names', () => {
        const trades = [
            trade(),
            trade({ resultName: 'Mace', stock: 0 }),
            trade({ resultName: 'Trident', chestFull: true }),
            trade({ resultName: 'Beacon' }),
            trade({ x: -40, y: 70, z: 15, world: 'world_nether', shopName: 'Rods', shopOwner: 'Bob', resultName: 'Blaze rod' }),
        ];

        const deals = buildShopDeals(trades, [], AT);

        expect(deals).toEqual({
            v: 1, at: AT,
            shops: [
                { x: 100, y: 64, z: 200, world: 'overworld', owner: 'Ann', offers: [
                    { item: 'Elytra', type: 'ELYTRA', amount: 1, costs: [{ name: 'Emerald', amount: 14 }], stock: 3 },
                    { item: 'Beacon', type: 'ELYTRA', amount: 1, costs: [{ name: 'Emerald', amount: 14 }], stock: 3 },
                ] },
                { x: -40, y: 70, z: 15, world: 'the_nether', shop: 'Rods', owner: 'Bob', offers: [
                    { item: 'Blaze rod', type: 'ELYTRA', amount: 1, costs: [{ name: 'Emerald', amount: 14 }], stock: 3 },
                ] },
            ],
        });
        expect(v.safeParse(ShopDealsSchema, deals).success).toBe(true);
    });

    test('gives the Deal % in whole percents, whether it is good, and estimates', () => {
        const trades = [trade(), trade({ resultName: 'Mace' }), trade({ resultName: 'Beacon' }), trade({ resultName: 'Bell' })];

        const judged = [
            deviation(-17.6, { isGood: true, basis: 'market' }),
            deviation(42.2, { isGood: false, basis: 'market' }),
            deviation(-40, { isGood: undefined, basis: 'estimate' }),
        ];

        const deals = buildShopDeals(trades, judged, AT);

        expect(deals.shops[0]?.offers.map(({ deal, good, estimate }) => ({ deal, good, estimate }))).toEqual([
            { deal: -18, good: true, estimate: undefined },
            { deal: 42, good: false, estimate: undefined },
            { deal: -40, good: undefined, estimate: true },
            { deal: undefined, good: undefined, estimate: undefined },
        ]);
    });

    test('leaves out the stock of admin shops, which is unlimited', () => {
        const deals = buildShopDeals([trade({ shopOwner: ADMIN_SHOP_OWNER })], [], AT);

        expect(deals.shops[0]?.offers[0]).not.toHaveProperty('stock');
    });

    test('gives the feed\'s type and custom name, for the mod to match map art', () => {
        const map = trade({ resultItem: { type: 'FILLED_MAP', name: 'Sunset', amount: 1 } });

        const deals = buildShopDeals([map], [], AT);

        expect(deals.shops[0]?.offers[0]).toMatchObject({ type: 'FILLED_MAP', name: 'Sunset' });
    });
});

test('the example in docs/shop-deals.md matches the schema', () => {
    const example: unknown = JSON.parse(readFileSync(new URL('../../docs/shop-deals/example.json', import.meta.url), 'utf8'));

    expect(v.safeParse(ShopDealsSchema, example).issues).toBeUndefined();
});
