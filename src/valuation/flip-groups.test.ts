import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { getFlipIdentity, groupFlips } from './flip-groups.js';
import { findFlips, type Flip } from './flips.js';

interface Offer {
    readonly shop: string;
    readonly owner: string;
    readonly x: number;
    readonly gives: readonly [number, string];
    readonly takes: readonly [number, string];
    readonly stock?: number;
}

function makeTrade({ shop, owner, x, gives, takes, stock = 10 }: Offer): Trade {
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: { type: takes[1], name: '', amount: takes[0] },
            stock,
        },
        { shopOwner: owner, shopName: shop, location: `${String(x)}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

// Ann's "Wood" shops sell 16 iron for 1 emerald; Ben's "Smithy" pays 1 emerald for 8 iron
const wood = (x: number, more: Partial<Offer> = {}): Trade =>
    makeTrade({ shop: 'Wood', owner: 'Ann', x, gives: [16, 'IRON_INGOT'], takes: [1, 'EMERALD'], ...more });
const smithy = (x = 1000, more: Partial<Offer> = {}): Trade =>
    makeTrade({ shop: 'Smithy', owner: 'Ben', x, gives: [1, 'EMERALD'], takes: [8, 'IRON_INGOT'], stock: 20, ...more });

const getValue = (name: string): number | undefined => (name === 'Emerald' ? 1 : undefined);
const flipsOf = (trades: readonly Trade[]): readonly Flip[] => findFlips(trades, { blockConversions: CONVERSIONS, getValue });

const CONVERSIONS: Readonly<BlockConversions> = {};

describe('groupFlips', () => {
    test('makes the same deal at three pairs of places one group, told by its nearest pair', () => {
        const groups = groupFlips(flipsOf([wood(0), wood(600), wood(300), smithy()]), CONVERSIONS);

        expect(groups).toHaveLength(1);
        const [group] = groups;
        expect(group?.flips).toHaveLength(3);
        expect(group?.nearest.distance).toBe(400);
        expect(group?.nearest.buy.trade.x).toBe(600);
        expect(group?.story).toMatchObject({ buy: { get: { amount: 160, unit: 'Iron ingot' }, shop: 'Wood' }, profit: { amount: 10, unit: 'Emerald' } });
    });

    test('never merges another profit or another owner', () => {
        const groups = groupFlips(flipsOf([
            wood(0),
            wood(300, { stock: 5 }),
            makeTrade({ shop: 'Wood', owner: 'Cy', x: 600, gives: [16, 'IRON_INGOT'], takes: [1, 'EMERALD'] }),
            smithy(),
        ]), CONVERSIONS);

        expect(groups.map(group => [group.nearest.buy.trade.shopOwner, group.story.profit.amount, group.flips.length]))
            .toEqual(expect.arrayContaining([['Ann', 10, 1], ['Ann', 5, 1], ['Cy', 10, 1]]));
        expect(groups).toHaveLength(3);
    });

    test('keeps the ranking: a group comes where its best flip came', () => {
        const [one, two] = flipsOf([wood(0), wood(300), smithy()]);
        const [other] = flipsOf([
            makeTrade({ shop: 'Gold', owner: 'Di', x: 0, gives: [16, 'GOLD_INGOT'], takes: [1, 'EMERALD'] }),
            makeTrade({ shop: 'Bank', owner: 'Ed', x: 50, gives: [1, 'EMERALD'], takes: [4, 'GOLD_INGOT'] }),
        ]);
        if (!one || !two || !other) { throw new Error('expected three flips'); }

        const groups = groupFlips([two, other, one], CONVERSIONS);

        expect(groups.map(group => group.flips)).toEqual([[two, one], [other]]);
        expect(groups[0]?.nearest.distance).toBe(700);
    });
});

describe('getFlipIdentity', () => {
    test('is the same at another place and after a price or stock change', () => {
        const [flip] = flipsOf([wood(0), smithy()]);
        const [elsewhere] = flipsOf([wood(5000), smithy(9000)]);
        const [moreStock] = flipsOf([wood(0), smithy(1000, { stock: 30 })]);
        const [dearer] = flipsOf([wood(0), smithy(1000, { gives: [2, 'EMERALD'] })]);
        for (const same of [elsewhere, moreStock, dearer]) {
            expect(same && getFlipIdentity(same)).toBe(flip && getFlipIdentity(flip));
        }
    });

    test('differs for another shop or owner', () => {
        const [flip] = flipsOf([wood(0), smithy()]);
        const [renamed] = flipsOf([wood(0, { shop: 'Logs' }), smithy()]);
        const [otherOwner] = flipsOf([wood(0), smithy(1000, { owner: 'Cy' })]);
        for (const other of [renamed, otherOwner]) {
            expect(other && getFlipIdentity(other)).not.toBe(flip && getFlipIdentity(flip));
        }
    });
});
