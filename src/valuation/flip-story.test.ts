import { beforeAll, describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import { blockConversionsStore } from '../stores/index.js';
import type { Trade } from '../types.js';
import { describeFlip, formatFlipProfit } from './flip-story.js';
import { findFlips, type Flip } from './flips.js';

interface Offer {
    readonly shop: string;
    readonly x: number;
    readonly gives: readonly [number, string];
    readonly takes: readonly [number, string];
    readonly stock: number;
}

// A shop owned by `<shop> owner`, named after the shop
function makeTrade({ shop, x, gives, takes, stock }: Offer): Trade {
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: { type: takes[1], name: '', amount: takes[0] },
            stock,
        },
        { shopOwner: `${shop} owner`, shopName: shop, location: `${String(x)}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

const VALUES: Readonly<Record<string, number>> = { 'Emerald': 1, 'Diamond': 9, 'Iron ingot': 1 / 16, 'Gunpowder': 0.1 };
const options = { getValue: (name: string): number | undefined => VALUES[name], isCurrency: (name: string) => name === 'Emerald' || name === 'Diamond' };

function onlyFlip(trades: readonly Trade[]): Flip {
    const [flip, ...rest] = findFlips(trades, options);
    expect(rest).toHaveLength(0);
    if (!flip) { throw new Error('expected a flip'); }
    return flip;
}

beforeAll(() => {
    blockConversionsStore.set({
        'diamond block': { base: 'diamond', multiplier: 9 },
        'emerald block': { base: 'emerald', multiplier: 9 },
    });
});

describe('describeFlip', () => {
    test('tells the trip in totals of one unit: 7 Diamond block in, 12 out, +5', () => {
        const ores = makeTrade({ shop: 'ORES', x: 0, gives: [1728, 'EMERALD_BLOCK'], takes: [7, 'DIAMOND_BLOCK'], stock: 1 });
        const moneyTalks = makeTrade({ shop: 'Money Talks', x: 6900, gives: [1, 'DIAMOND'], takes: [16, 'EMERALD_BLOCK'], stock: 200 });
        const story = describeFlip(onlyFlip([ores, moneyTalks]));

        expect(story).toMatchObject({
            item: 'Emerald block',
            buy: { action: 'Buy 1,728 Emerald block', shop: 'ORES', shopTitle: 'ORES by ORES owner', pay: { amount: 7, unit: 'Diamond block' } },
            sell: { action: 'Sell them', shop: 'Money Talks', get: { amount: 12, unit: 'Diamond block' } },
            profit: { amount: 5, unit: 'Diamond block', percent: 71, estimated: false },
            leftover: undefined,
            note: undefined,
        });
        // The shop's own lots stay in the tooltip
        expect(story.buy.detail).toBe('1 × 1,728 Emerald block for 7 Diamond block');
        expect(story.sell.detail).toBe('108 × 16 Emerald block for 1 Diamond');
        expect(formatFlipProfit(story)).toBe('+5 Diamond block');
    });

    test('counts in the base item when a total is not a whole number of blocks, never mixing units', () => {
        // Paid 5 Diamond block (45 Diamond), paid out 60 Diamond (6⅔ blocks)
        const sellsForBlocks = makeTrade({ shop: 'Boom', x: 0, gives: [64, 'GUNPOWDER'], takes: [1, 'DIAMOND_BLOCK'], stock: 5 });
        const buysForDiamonds = makeTrade({ shop: 'Creeper Farm', x: 300, gives: [12, 'DIAMOND'], takes: [64, 'GUNPOWDER'], stock: 5 });
        const story = describeFlip(onlyFlip([sellsForBlocks, buysForDiamonds]));

        expect(story).toMatchObject({
            buy: { action: 'Buy 320 Gunpowder', pay: { amount: 45, unit: 'Diamond' } },
            sell: { action: 'Sell them', get: { amount: 60, unit: 'Diamond' } },
            profit: { amount: 15, unit: 'Diamond', percent: 33, estimated: false },
        });
        expect(formatFlipProfit(story)).toBe('+15 Diamond');
    });

    test('adds up a sell trade used many times, and says what is left over', () => {
        // 2 sales of 2 iron take 4 of the 5 bought
        const sellsFive = makeTrade({ shop: 'Iron Mine', x: 0, gives: [5, 'IRON_INGOT'], takes: [1, 'EMERALD'], stock: 100 });
        const buysTwo = makeTrade({ shop: 'Smithy', x: 50, gives: [1, 'EMERALD'], takes: [2, 'IRON_INGOT'], stock: 2 });
        const story = describeFlip(onlyFlip([sellsFive, buysTwo]));

        expect(story).toMatchObject({
            buy: { action: 'Buy 5 Iron ingot', pay: { amount: 1, unit: 'Emerald' } },
            sell: { action: 'Sell 4 Iron ingot', get: { amount: 2, unit: 'Emerald' }, detail: '2 × 2 Iron ingot for 1 Emerald' },
            leftover: { amount: 1, unit: 'Iron ingot' },
            profit: { amount: 1, unit: 'Emerald', percent: 150 },
        });
    });

    test('keeps each side in its own currency and marks the profit ≈ when the currencies differ', () => {
        const buy = makeTrade({ shop: 'Iron Mine', x: 0, gives: [16, 'IRON_INGOT'], takes: [9, 'EMERALD'], stock: 10 });
        const sell = makeTrade({ shop: 'Bank', x: 100, gives: [2, 'DIAMOND'], takes: [16, 'IRON_INGOT'], stock: 10 });
        const flip: Flip = {
            item: 'Iron ingot',
            currency: 'Emerald',
            buy: { trade: buy, uses: 1, itemAmount: 16, currencyAmount: 9, currency: 'Emerald' },
            sell: { trade: sell, uses: 1, itemAmount: 16, currencyAmount: 2, currency: 'Diamond' },
            profit: 9,
            margin: 1,
            profitValue: 9,
            distance: 100,
        };
        const story = describeFlip(flip);

        expect(story).toMatchObject({
            buy: { pay: { amount: 1, unit: 'Emerald block' } },
            sell: { get: { amount: 2, unit: 'Diamond' } },
            profit: { amount: 1, unit: 'Emerald block', estimated: true },
        });
        expect(formatFlipProfit(story)).toBe('≈ +1 Emerald block');
        expect(story.note).toBe('Paid in Emerald, paid out in Diamond: the profit is ≈, at the exchange rate');
    });
});
