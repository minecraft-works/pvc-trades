import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { processTrade } from '../library.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { getBulkItemOf } from './bulk-item.js';
import { createCurrencyTest, type CurrencyConverter } from './bulk-rates.js';
import { type BulkSalePlan, findItemBuyers, findPayoutCurrencies, planBulkSale } from './bulk-sell.js';

const CONVERSIONS: Readonly<BlockConversions> = {
    'diamond block': { base: 'diamond', multiplier: 9 },
    'emerald block': { base: 'emerald', multiplier: 9 },
    'iron block': { base: 'iron ingot', multiplier: 9 },
};

type Stack = readonly [number, string] | Item;

interface BuyerSpec {
    /** What the shop pays out */
    readonly pays: Stack;
    /** What it takes */
    readonly takes: Stack;
    /** A second cost item */
    readonly alsoTakes?: Stack;
    readonly stock: number;
    readonly owner?: string;
    /** A trade of the same shop as this one (same location and owner) */
    readonly besides?: Trade;
}

let shops = 0;

const toItem = (stack: Stack): Item => ('type' in stack ? stack : { type: stack[1], name: '', amount: stack[0] });

/**
 * A trade that takes something and pays for it, at a shop of its own or of another trade
 * @param spec - What it pays and takes, and its stock
 * @returns The trade
 */
function buyer(spec: BuyerSpec): Trade {
    shops++;
    const { besides } = spec;
    const location = besides ? `${String(besides.x)}.0, ${String(besides.y)}.0, ${String(besides.z)}.0` : `${String(shops * 100)}.0, 64.0, 0.0`;
    return processTrade(
        { resultItem: toItem(spec.pays), stock: spec.stock, item1: toItem(spec.takes), ...(spec.alsoTakes && { item2: toItem(spec.alsoTakes) }) },
        { location, shopOwner: spec.owner ?? besides?.shopOwner ?? `Owner ${String(shops)}`, world: 'World', recipes: [] },
        []
    );
}

/** Emerald value per unit; the coin's rate is only an estimate, dirt has none */
const RATES: Readonly<Record<string, { readonly value: number; readonly estimated: boolean } | undefined>> = {
    'emerald': { value: 1, estimated: false },
    'diamond': { value: 160, estimated: false },
    'bb coin': { value: 20, estimated: true },
    'cobblestone': { value: 0.001, estimated: true },
    'golden carrot': { value: 0.5, estimated: true },
};
const converter: CurrencyConverter = {
    blockConversions: CONVERSIONS,
    reference: 'Emerald',
    convert: (name, amount) => {
        const rate = RATES[name.toLowerCase()];
        return rate && { value: amount * rate.value, estimated: rate.estimated };
    },
};
const isCurrency = createCurrencyTest(['Diamond', 'Emerald'], CONVERSIONS);

const sell = (amount: number, trades: readonly Trade[], options = {}): BulkSalePlan =>
    planBulkSale({ item: 'Golden carrot', amount }, trades, converter, { isCurrency, ...options });

const tradesOf = (plan: BulkSalePlan): readonly (readonly [Trade, number])[] => plan.lines.map(line => [line.trade, line.purchases] as const);

const CARROT = 'GOLDEN_CARROT';

describe('planBulkSale', () => {
    test('sells to the best paying buyers per unit first, in whole trades within stock', () => {
        const poor = buyer({ pays: [1, 'EMERALD'], takes: [16, CARROT], stock: 100 });
        const best = buyer({ pays: [8, 'EMERALD'], takes: [32, CARROT], stock: 2 });
        const good = buyer({ pays: [3, 'EMERALD'], takes: [16, CARROT], stock: 1 });

        const plan = sell(128, [poor, best, good]);
        expect(tradesOf(plan)).toEqual([[best, 2], [good, 1], [poor, 3]]);
        expect(plan).toMatchObject({ offered: 128, sold: 128, leftover: 0, referenceTotal: 22, estimated: false });
        expect(plan.totals).toEqual([{ name: 'Emerald', amount: 22 }]);
    });

    test('never sells more than offered, and reports what no buyer takes', () => {
        const stacks = buyer({ pays: [10, 'EMERALD'], takes: [64, CARROT], stock: 1 });
        const tens = buyer({ pays: [1, 'EMERALD'], takes: [10, CARROT], stock: 2 });
        // 100: one stack (64), then 3 lots of 10 would be 30 but the shop pays twice; 16 stay
        const plan = sell(100, [stacks, tens]);
        expect(tradesOf(plan)).toEqual([[stacks, 1], [tens, 2]]);
        expect(plan).toMatchObject({ sold: 84, leftover: 16 });
        // A lot larger than what is left is never made
        expect(tradesOf(sell(50, [stacks]))).toEqual([]);
        expect(sell(50, [stacks]).leftover).toBe(50);
    });

    test('a shop pays all its trades of one currency from one pile', () => {
        const singles = buyer({ pays: [1, 'EMERALD'], takes: [8, CARROT], stock: 10 });
        // Pays 10 Emerald a trade; its 10 Emerald (stock 10 of the other trade) last one trade
        const tens = buyer({ pays: [10, 'EMERALD'], takes: [64, CARROT], stock: 1, besides: singles });
        const plan = sell(128, [singles, tens]);
        expect(tradesOf(plan)).toEqual([[tens, 1]]);
        expect(plan.leftover).toBe(64);
    });

    test('leaves out shops with a full chest, and counts them', () => {
        const full = { ...buyer({ pays: [64, 'EMERALD'], takes: [1, CARROT], stock: 54 }), chestFull: true };
        const open = buyer({ pays: [1, 'EMERALD'], takes: [8, CARROT], stock: 10 });
        const plan = sell(16, [full, open]);
        expect(tradesOf(plan)).toEqual([[open, 2]]);
        expect(plan.chestFull).toBe(1);
    });

    test('admin shops buy without limit', () => {
        const admin = buyer({ pays: [1, 'EMERALD'], takes: [4, CARROT], stock: 1, owner: ADMIN_SHOP_OWNER });
        const plan = sell(400, [admin]);
        expect(tradesOf(plan)).toEqual([[admin, 100]]);
        expect(plan.leftover).toBe(0);
    });

    test('compares currencies in the reference currency and sums the payout per currency', () => {
        const inDiamonds = buyer({ pays: [1, 'DIAMOND'], takes: [64, CARROT], stock: 1 });
        const inBlocks = buyer({ pays: [1, 'EMERALD_BLOCK'], takes: [16, CARROT], stock: 1 });
        const plan = sell(80, [inBlocks, inDiamonds]);
        // 160 for 64 (2.5 each) before 9 for 16 (0.56 each)
        expect(tradesOf(plan)).toEqual([[inDiamonds, 1], [inBlocks, 1]]);
        expect(plan.totals).toEqual([{ name: 'Diamond', amount: 1 }, { name: 'Emerald', amount: 9 }]);
        expect(plan.referenceTotal).toBe(169);
    });

    test('takes blocks and shulker boxes of a plain item in base units', () => {
        const blocks = buyer({ pays: [20, 'EMERALD'], takes: [1, 'DIAMOND_BLOCK'], stock: 5 });
        const box = buyer({ pays: [64, 'EMERALD_BLOCK'], takes: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 27x DIAMOND'] }, stock: 1 });
        const plan = planBulkSale({ item: 'Diamond', amount: 30 }, [blocks, box], converter, { isCurrency });
        // The box (21.3 an item) takes 27, then blocks take 9 at a time: only 3 left
        expect(tradesOf(plan)).toEqual([[box, 1]]);
        expect(plan).toMatchObject({ name: 'Diamond', sold: 27, leftover: 3 });
    });

    test('an enchanted, named or lore-bearing item only sells as that exact stack', () => {
        const mending: Item = { type: 'ELYTRA', name: '', amount: 1, enchant: { mending: 1 } };
        const plainBuyer = buyer({ pays: [10, 'DIAMOND'], takes: [1, 'ELYTRA'], stock: 5 });
        const mendingBuyer = buyer({ pays: [20, 'DIAMOND'], takes: mending, stock: 5 });
        const item = getBulkItemOf(mending, CONVERSIONS);
        const plan = planBulkSale({ item: item?.name ?? '', amount: 2, stack: item?.stack }, [plainBuyer, mendingBuyer], converter, { isCurrency });
        expect(tradesOf(plan)).toEqual([[mendingBuyer, 2]]);
        expect(tradesOf(planBulkSale({ item: 'Elytra', amount: 2 }, [plainBuyer, mendingBuyer], converter, { isCurrency }))).toEqual([[plainBuyer, 2]]);
    });

    test('skips trades that want another item too, and trades that only change its form', () => {
        const mixed = buyer({ pays: [64, 'EMERALD'], takes: [1, CARROT], alsoTakes: [1, 'DIRT'], stock: 5 });
        const doubled = buyer({ pays: [2, 'EMERALD'], takes: [64, CARROT], alsoTakes: [64, CARROT], stock: 5 });
        const plan = sell(128, [mixed, doubled]);
        expect(tradesOf(plan)).toEqual([[doubled, 1]]);
        expect(plan.mixedCost).toBe(1);

        const compact = buyer({ pays: [1, 'DIAMOND_BLOCK'], takes: [9, 'DIAMOND'], stock: 5 });
        const diamonds = planBulkSale({ item: 'Diamond', amount: 9 }, [compact], converter, { isCurrency });
        expect(diamonds.lines).toEqual([]);
        expect(diamonds.mixedCost + diamonds.paidInGoods + diamonds.unpriced).toBe(0);
    });

    test('uses buyers that pay in goods only when nobody pays money', () => {
        const goods = buyer({ pays: [64, 'COBBLESTONE'], takes: [1, CARROT], stock: 10 });
        const money = buyer({ pays: [1, 'EMERALD'], takes: [8, CARROT], stock: 10 });
        const withMoney = sell(16, [goods, money]);
        expect(tradesOf(withMoney)).toEqual([[money, 2]]);
        expect(withMoney).toMatchObject({ paidInGoods: 1, goodsOnly: false });

        const onlyGoods = sell(2, [goods]);
        expect(tradesOf(onlyGoods)).toEqual([[goods, 2]]);
        expect(onlyGoods).toMatchObject({ paidInGoods: 0, goodsOnly: true });
    });

    test('counts buyers whose payout has no rate', () => {
        const dirt = buyer({ pays: [1, 'DIRT'], takes: [1, CARROT], stock: 10 });
        const coin = buyer({ pays: { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1 }, takes: [1, CARROT], stock: 10 });
        const plan = planBulkSale({ item: 'Golden carrot', amount: 1 }, [dirt, coin], converter, { isCurrency: () => true });
        expect(tradesOf(plan)).toEqual([[coin, 1]]);
        expect(plan).toMatchObject({ unpriced: 1, estimated: true });
    });

    test('leaves out hidden shops', () => {
        const hidden = buyer({ pays: [64, 'EMERALD'], takes: [1, CARROT], stock: 10 });
        const shown = buyer({ pays: [1, 'EMERALD'], takes: [1, CARROT], stock: 10 });
        const plan = sell(3, [hidden, shown], { isHidden: (trade: Trade) => trade === hidden });
        expect(tradesOf(plan)).toEqual([[shown, 3]]);
        expect(plan.chestFull + plan.unpriced + plan.paidInGoods).toBe(0);
    });

    test('sells nothing for a zero or invalid amount', () => {
        const any = buyer({ pays: [1, 'EMERALD'], takes: [1, CARROT], stock: 10 });
        expect(sell(0, [any]).lines).toEqual([]);
        expect(sell(Number.NaN, [any])).toMatchObject({ offered: 0, leftover: 0 });
    });
});

describe('payout currency', () => {
    const SPONSOR_TOKEN: Item = { type: 'EMERALD', name: '<<Sponsor Token>>', amount: 1, lore: ['Use this token to sponsor'] };
    const withIron = createCurrencyTest(['Diamond', 'Emerald', 'Iron ingot'], CONVERSIONS);

    test('offers the currencies the buyers pay in, most buyers first, a core currency first on a tie', () => {
        const trades = [
            buyer({ pays: [8, 'EMERALD'], takes: [1, 'DIAMOND'], stock: 10 }),
            buyer({ pays: [1, 'EMERALD_BLOCK'], takes: [1, 'DIAMOND'], stock: 10 }),
            buyer({ pays: SPONSOR_TOKEN, takes: [18, 'DIAMOND'], stock: 10 }),
            buyer({ pays: [32, 'IRON_BLOCK'], takes: [1, 'DIAMOND'], stock: 10 }),
            // Its own form, goods, a full chest and a hidden shop are no payout
            buyer({ pays: [1, 'DIAMOND_BLOCK'], takes: [9, 'DIAMOND'], stock: 10 }),
            buyer({ pays: [1, 'ELYTRA'], takes: [20, 'DIAMOND'], stock: 10 }),
            { ...buyer({ pays: [64, 'GOLD_INGOT'], takes: [1, 'DIAMOND'], stock: 54 }), chestFull: true },
            buyer({ pays: [64, 'GOLD_INGOT'], takes: [1, 'DIAMOND'], stock: 5, owner: 'Hidden' }),
        ];
        const payouts = findPayoutCurrencies({ item: 'Diamond' }, trades, {
            isCurrency: withIron,
            core: ['Diamond', 'Emerald', 'Iron ingot', 'Gold ingot'],
            isHidden: trade => trade.shopOwner === 'Hidden',
            blockConversions: CONVERSIONS,
        });
        expect(payouts.map(payout => [payout.name, payout.buyers, payout.core])).toEqual([
            ['Emerald', 2, true],
            ['Iron ingot', 1, true],
            ['<<sponsor token>>', 1, false],
        ]);
        // Named as the table names the token
        expect(payouts[2]?.label).toBe(trades[2]?.resultName);
    });

    test('within one payout currency, ranks by the exact amount paid per unit', () => {
        const blocks = buyer({ pays: [1, 'EMERALD_BLOCK'], takes: [16, CARROT], stock: 1 });
        const emeralds = buyer({ pays: [1, 'EMERALD'], takes: [2, CARROT], stock: 100 });
        const coins = buyer({ pays: { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1 }, takes: [16, CARROT], stock: 10 });
        const inEmerald = sell(32, [emeralds, coins, blocks], { payout: 'Emerald' });
        expect(tradesOf(inEmerald)).toEqual([[blocks, 1], [emeralds, 8]]);
        expect(inEmerald).toMatchObject({ estimated: false, totals: [{ name: 'Emerald', amount: 17 }], referenceTotal: 17 });
        // A currency named by its block is the same payout
        expect(tradesOf(sell(32, [emeralds, coins, blocks], { payout: 'Emerald block' }))).toEqual([[blocks, 1], [emeralds, 8]]);
    });

    test('in any currency, compares them at the exchange rates, estimates marked', () => {
        const emeralds = buyer({ pays: [1, 'EMERALD'], takes: [2, CARROT], stock: 100 });
        const coins = buyer({ pays: { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1 }, takes: [16, CARROT], stock: 1 });
        const any = planBulkSale({ item: 'Golden carrot', amount: 32 }, [emeralds, coins], converter, { isCurrency: () => true });
        expect(tradesOf(any)).toEqual([[coins, 1], [emeralds, 8]]);
        expect(any).toMatchObject({ estimated: true, totals: [{ name: 'Bb coin', amount: 1 }, { name: 'Emerald', amount: 8 }] });
    });
});

describe('findItemBuyers', () => {
    test('finds the trades that take the item, alone or with another, in stock or not', () => {
        const alone = buyer({ pays: [1, 'EMERALD'], takes: [1, CARROT], stock: 0 });
        const mixed = buyer({ pays: [1, 'EMERALD'], takes: [1, 'DIRT'], alsoTakes: [1, CARROT], stock: 1 });
        const other = buyer({ pays: [1, 'EMERALD'], takes: [1, 'DIRT'], stock: 1 });
        expect(findItemBuyers([alone, mixed, other], { item: 'minecraft:golden_carrot' }, CONVERSIONS)).toEqual([alone, mixed]);
    });
});
