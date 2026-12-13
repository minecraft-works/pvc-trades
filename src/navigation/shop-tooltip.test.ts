/**
 * Unit tests for findNearestShop in src/navigation/shop-tooltip.ts
 */
import { describe, expect, test } from 'vitest';

import type { RouteStop } from '../routing/route-stop.js';
import { createTrade } from '../test-fixtures.js';
import { findNearestShop } from './shop-tooltip.js';

const OVERWORLD = 'overworld';
const THE_NETHER = 'the_nether';

const shopStop = (x: number, z: number, world = OVERWORLD): RouteStop => {
    const isNether = world === THE_NETHER;
    return {
        type: 'shop',
        y: 64,
        displayX: isNether ? x * 8 : x,
        displayZ: isNether ? z * 8 : z,
        cartItem: { quantity: 1, trade: createTrade(1, 1, 'Diamond', 1, world) },
        x, z, world, isNether,
    };
};

const player = (x: number, z: number, world = OVERWORLD) => ({ y: 64, x, z, world });

describe('findNearestShop', () => {
    test('picks the closer of two shops in range', () => {
        const near = shopStop(30, 0);
        const far = shopStop(-60, 0);

        const result = findNearestShop(player(0, 0), [far, near]);

        expect(result?.shop).toBe(near);
        expect(result?.distance).toBe(30);
        expect(result?.shopKey).toBe('30,0');
    });

    test('ignores shops 100 blocks or further away', () => {
        expect(findNearestShop(player(0, 0), [shopStop(100, 0), shopStop(0, 150)])).toBeUndefined();
    });

    test('ignores stops without a cart item, such as portals', () => {
        const portal: RouteStop = { ...shopStop(5, 0), type: 'portal' };
        delete portal.cartItem;

        expect(findNearestShop(player(0, 0), [portal, shopStop(50, 0)])?.distance).toBe(50);
    });

    test('measures nether shops in overworld-equivalent blocks', () => {
        // Nether (10, 0) is overworld (80, 0): farther than the overworld shop at 60
        const nether = shopStop(10, 0, THE_NETHER);
        const overworld = shopStop(60, 0);

        expect(findNearestShop(player(0, 0), [nether, overworld])?.shop).toBe(overworld);
    });
});
