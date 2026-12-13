import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { CurrencyConverter } from './bulk-rates.js';
import { type BulkSalePlan, type PayoutCurrency, planBulkSale } from './bulk-sell.js';
import { describeLeftover, describeNoSale, describeSaleAnnouncement, describeSaleShop, describeSaleSkipped, describeSaleTotal, pickShownPayouts, summarizeSale } from './bulk-sell-summary.js';
import { groupByShop } from './bulk-summary.js';

const CONVERSIONS: Readonly<BlockConversions> = {
    'diamond block': { base: 'diamond', multiplier: 9 },
    'emerald block': { base: 'emerald', multiplier: 9 },
};

const item = (amount: number, type: string): Item => ({ type, amount, name: '' });

/**
 * A trade that takes something and pays for it
 * @param pays - What it pays
 * @param takes - What it takes
 * @param at - X of the shop, so trades with the same X are one shop
 * @param stock - Times it can be made
 * @returns The trade
 */
function buyer(pays: Item, takes: Item, at: number, stock = 100): Trade {
    return processTrade(
        { stock, resultItem: pays, item1: takes },
        { world: 'World', recipes: [], location: `${String(at)}.0, 64.0, 0.0`, shopName: `Shop ${String(at)}`, shopOwner: `Owner ${String(at)}` },
        []
    );
}

const RATES: Readonly<Record<string, number>> = { emerald: 1, diamond: 160 };
const converter: CurrencyConverter = {
    blockConversions: CONVERSIONS,
    reference: 'Emerald',
    convert: (name, amount) => {
        const rate = RATES[name.toLowerCase()];
        return rate === undefined ? undefined : { value: amount * rate, estimated: false };
    },
};

const sell = (amount: number, trades: readonly Trade[]): BulkSalePlan => planBulkSale({ item: 'Golden carrot', amount }, trades, converter);

describe('describeSaleShop', () => {
    test('what a shop pays in all, its trades × payout, and what a lot takes', () => {
        const blocks = buyer(item(7, 'DIAMOND_BLOCK'), item(64, 'GOLDEN_CARROT'), 100);
        const plan = sell(128, [blocks]);
        const [shop] = groupByShop(plan.lines);
        expect(shop && describeSaleShop(shop, plan, CONVERSIONS)).toEqual({ cost: '+ 14 Diamond block', each: '2 × 7', gets: 'takes 128' });
    });

    test('several trades of one shop: their payouts summed per currency, in lots', () => {
        const ones = buyer(item(1, 'EMERALD'), item(1, 'GOLDEN_CARROT'), 100, 5);
        const nines = buyer(item(1, 'EMERALD_BLOCK'), item(8, 'GOLDEN_CARROT'), 100, 2);
        const plan = sell(21, [ones, nines]);
        const [shop] = groupByShop(plan.lines);
        // 2 × 9 + 5 × 1 = 23 Emerald for 21 carrots
        expect(shop && describeSaleShop(shop, plan, CONVERSIONS)).toEqual({ cost: '+ 2 Emerald block + 5 Emerald', each: '2 lots', gets: 'takes 21' });
    });
});

describe('the sale footer', () => {
    test('sums up what sells to how many shops and what it brings in', () => {
        const first = buyer(item(1, 'DIAMOND'), item(64, 'GOLDEN_CARROT'), 100, 1);
        const second = buyer(item(9, 'EMERALD'), item(16, 'GOLDEN_CARROT'), 200, 1);
        const plan = sell(92, [first, second]);
        expect(summarizeSale(plan, 'Golden carrot')).toBe('Sell 80 Golden carrot · 2 shops');
        expect(describeSaleTotal(plan, CONVERSIONS)).toEqual({ total: '+ 1 Diamond + 1 Emerald block', detail: '19 Emerald block in total', title: undefined });
        expect(describeLeftover(plan)).toBe('No buyer for 12 left');
        expect(describeSaleAnnouncement(plan, 'Golden carrot', CONVERSIONS)).toBe('Sell 80 Golden carrot to 2 shops for 1 Diamond + 1 Emerald block, 19 Emerald block in total. No buyer for 12 left');
    });

    test('says nothing to sell, nothing left over and no total when no buyer takes it', () => {
        const plan = sell(10, []);
        expect(summarizeSale(plan, 'Golden carrot')).toBeUndefined();
        expect(describeLeftover(plan)).toBeUndefined();
        expect(describeSaleTotal(plan, CONVERSIONS).total).toBe('');
        expect(describeSaleAnnouncement(plan, 'Golden carrot', CONVERSIONS)).toBe('Nobody is buying it');
        expect(describeNoSale(plan, 'Golden carrot')).toBe('Nobody is buying Golden carrot right now.');
    });

    test('says when every buyer takes more than offered', () => {
        const stacks = buyer(item(1, 'EMERALD'), item(64, 'GOLDEN_CARROT'), 100);
        expect(describeNoSale(sell(10, [stacks]), 'Golden carrot')).toBe('Buyers take at least 64 at a time.');
    });
});

const names = (shown: readonly PayoutCurrency[]): readonly string[] => shown.map(({ name }) => name);

describe('pickShownPayouts', () => {
    const payouts = ['Emerald', 'Iron ingot', 'Gold ingot', 'Bb coin', 'Inactivity ticket'].map((name): PayoutCurrency => ({ name, label: name, buyers: 1, core: true }));

    test('shows the first ones that fit, all of them when expanded or when they all fit', () => {
        expect(names(pickShownPayouts(payouts, 'Emerald', 3, false))).toEqual(['Emerald', 'Iron ingot', 'Gold ingot']);
        expect(names(pickShownPayouts(payouts, undefined, 3, false))).toEqual(['Emerald', 'Iron ingot', 'Gold ingot']);
        expect(pickShownPayouts(payouts, 'Emerald', 3, true)).toEqual(payouts);
        expect(pickShownPayouts(payouts, 'Emerald', 5, false)).toEqual(payouts);
    });

    test('keeps the chosen currency in view, in the last place, when it is further down', () => {
        expect(names(pickShownPayouts(payouts, 'Inactivity ticket', 3, false))).toEqual(['Emerald', 'Iron ingot', 'Inactivity ticket']);
        expect(names(pickShownPayouts(payouts, 'Bb coin', 1, false))).toEqual(['Bb coin']);
        expect(names(pickShownPayouts(payouts, 'Emerald', 0, false))).toEqual(['Emerald']);
    });
});

describe('describeSaleSkipped', () => {
    test('counts the buyers left out, with the reasons in its tooltip', () => {
        expect(describeSaleSkipped({ mixedCost: 2, chestFull: 1, unpriced: 1 })).toEqual({
            text: '4 offers skipped',
            title: 'Skipped: 2 also want another item, 1 full chest, 1 without an exchange rate',
        });
        expect(describeSaleSkipped({ mixedCost: 0, chestFull: 0, unpriced: 0 })).toBeUndefined();
    });
});
