import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { createTrade } from '../test-fixtures.js';
import { drawFrom, getAvailable, getPileSizes, toPileDraw } from './bulk-piles.js';

const DIAMOND = 'Diamond';

// One shop selling diamonds by 1 (stock 640) and by 64 (stock 10): one pile of 640
const single = createTrade(1, 2, DIAMOND, 640);
const stacks = createTrade(64, 100, DIAMOND, 10);
const elsewhere = { ...createTrade(1, 2, DIAMOND, 5), x: 500 };

describe('getPileSizes', () => {
    test('a shop\'s trades handing out the same stack share one pile, the largest stock × amount', () => {
        const sizes = getPileSizes([single, stacks, elsewhere]);
        expect([...sizes.values()]).toEqual([640, 5]);
    });

    test('a different stack is a pile of its own', () => {
        const blocks = createTrade(1, 18, 'Diamond block', 3);
        expect(getPileSizes([single, blocks]).size).toBe(2);
    });
});

describe('toPileDraw', () => {
    test('a trade draws its amount from its pile, within its stock', () => {
        const sizes = getPileSizes([single, stacks]);
        const draw = toPileDraw(stacks, sizes);
        expect(draw).toMatchObject({ draw: 64, limit: 10, pileSize: 640 });
        expect(draw.pile).toBe(toPileDraw(single, sizes).pile);
    });

    test('an admin shop has no limit (ADR-024)', () => {
        const admin = { ...stacks, shopOwner: ADMIN_SHOP_OWNER };
        expect(toPileDraw(admin, getPileSizes([admin]))).toMatchObject({ limit: Number.POSITIVE_INFINITY, pileSize: Number.POSITIVE_INFINITY });
    });
});

describe('getAvailable and drawFrom', () => {
    const sizes = getPileSizes([single, stacks]);
    const byOne = toPileDraw(single, sizes);
    const byStack = toPileDraw(stacks, sizes);

    test('a full pile allows the trade\'s own stock, or what the pile holds', () => {
        expect(getAvailable(byStack, new Map())).toBe(10);
        expect(getAvailable(byOne, new Map())).toBe(640);
    });

    test('what one trade takes is gone for the others of the pile', () => {
        const piles = drawFrom(new Map(), byStack, 9);
        expect(piles.get(byStack.pile)).toBe(640 - 9 * 64);
        expect(getAvailable(byOne, piles)).toBe(64);
        expect(getAvailable(byStack, piles)).toBe(1);
    });

    test('leaves the piles as they were, and unchanged when nothing is taken', () => {
        const before = new Map<string, number>();
        expect(drawFrom(before, byOne, 0)).toBe(before);
        drawFrom(before, byOne, 3);
        expect(before.size).toBe(0);
    });
});
