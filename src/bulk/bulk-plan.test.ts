import { describe, expect, test } from 'vitest';

import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { processTrade } from '../library.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { getBulkItem } from './bulk-item.js';
import type { BulkNeed } from './bulk-lots.js';
import { type BulkPlan, findItemTrades, planBulkPurchase } from './bulk-plan.js';
import { createCurrencyTest, type CurrencyConverter } from './bulk-rates.js';

const CONVERSIONS: Readonly<BlockConversions> = {
    'diamond block': { base: 'diamond', multiplier: 9 },
    'emerald block': { base: 'emerald', multiplier: 9 },
};

const CARROT = 'GOLDEN_CARROT';

interface OfferSpec {
    readonly gives: readonly [number, string] | Item;
    readonly takes: readonly [number, string];
    readonly stock: number;
    readonly owner?: string;
    /** A trade of the same shop as this one (same location and owner) */
    readonly besides?: Trade;
}

let shops = 0;

/**
 * A trade at a shop of its own, or of the shop of another trade
 * @param spec - What it gives and takes, and its stock
 * @param spec.gives - Amount and type, or the whole item stack
 * @param spec.takes - Amount and type of the payment
 * @param spec.stock - Times the trade can be made
 * @param spec.owner - Shop owner, a new one by default
 * @param spec.besides - A trade of the same shop
 * @returns The trade
 */
function offer({ gives, takes, stock, owner, besides }: OfferSpec): Trade {
    shops++;
    const resultItem: Item = 'type' in gives ? gives : { type: gives[1], name: '', amount: gives[0] };
    const location = besides ? `${String(besides.x)}.0, ${String(besides.y)}.0, ${String(besides.z)}.0` : `${String(shops * 100)}.0, 64.0, 0.0`;
    return processTrade(
        { resultItem, stock, item1: { type: takes[1], name: '', amount: takes[0] } },
        { location, shopOwner: owner ?? besides?.shopOwner ?? `Owner ${String(shops)}`, world: 'World', recipes: [] },
        []
    );
}

/** Emerald value per unit; the coin's rate is only an estimate, dirt has none */
const RATES: Readonly<Record<string, { readonly value: number; readonly estimated: boolean } | undefined>> = {
    'emerald': { value: 1, estimated: false },
    'diamond': { value: 160, estimated: false },
    'bb coin': { value: 20, estimated: true },
    'cobblestone': { value: 0.001, estimated: true },
};
const converter: CurrencyConverter = {
    blockConversions: CONVERSIONS,
    reference: 'Emerald',
    convert: (name, amount) => {
        const rate = RATES[name.toLowerCase()];
        return rate && { value: amount * rate.value, estimated: rate.estimated };
    },
};

const plan = (needs: readonly BulkNeed[], trades: readonly Trade[]): BulkPlan => planBulkPurchase(needs, trades, converter);

/**
 * Purchases per trade of a need
 * @param result - The plan
 * @param index - Which need, the first by default
 * @returns Trade and purchases of each line
 */
const purchasesOf = (result: BulkPlan, index = 0): readonly (readonly [Trade, number])[] =>
    result.needs[index]?.lines.map(line => [line.trade, line.purchases] as const) ?? [];

describe('planBulkPurchase', () => {
    test('buys the cheapest offers per unit first, in whole purchases within stock', () => {
        const half = offer({ gives: [16, CARROT], takes: [8, 'EMERALD'], stock: 3 });
        const quarter = offer({ gives: [32, CARROT], takes: [8, 'EMERALD'], stock: 2 });
        const dear = offer({ gives: [8, CARROT], takes: [8, 'EMERALD'], stock: 10 });

        const result = plan([{ item: 'Golden carrot', amount: 96 }], [dear, half, quarter]);
        expect(purchasesOf(result)).toEqual([[quarter, 2], [half, 2]]);
        expect(result.needs[0]).toMatchObject({ name: 'Golden carrot', wanted: 96, received: 96, shortfall: 0 });
        expect(result.referenceTotal).toBe(32);
        expect(result.totals).toEqual([{ name: 'Emerald', amount: 32 }]);
    });

    test('rounds a lot up only when covering the rest with dearer offers costs more', () => {
        const stacks = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const singles = offer({ gives: [1, CARROT], takes: [2, 'EMERALD'], stock: 100 });
        // A second stack (64) is cheaper than 36 singles (72)
        expect(purchasesOf(plan([{ item: 'Golden carrot', amount: 100 }], [stacks, singles]))).toEqual([[stacks, 2]]);

        const tens = offer({ gives: [10, CARROT], takes: [11, 'EMERALD'], stock: 100 });
        // 4 lots of 10 (44) are cheaper than a second stack (64): 104 carrots, the least overshoot at that price
        const result = plan([{ item: 'Golden carrot', amount: 100 }], [stacks, tens]);
        expect(purchasesOf(result)).toEqual([[stacks, 1], [tens, 4]]);
        expect(result.needs[0]).toMatchObject({ received: 104, shortfall: 0 });
    });

    test('at equal cost, overshoots least', () => {
        const big = offer({ gives: [16, CARROT], takes: [16, 'EMERALD'], stock: 5 });
        const small = offer({ gives: [4, CARROT], takes: [4, 'EMERALD'], stock: 5 });
        const result = plan([{ item: 'Golden carrot', amount: 20 }], [big, small]);
        expect(result.needs[0]?.received).toBe(20);
        expect(result.referenceTotal).toBe(20);
    });

    test('leaves out shops with a full chest and sold-out trades', () => {
        const full = { ...offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 54 }), chestFull: true };
        const soldOut = offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 0 });
        const open = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 5 });
        const result = plan([{ item: 'Golden carrot', amount: 64 }], [full, soldOut, open]);
        expect(purchasesOf(result)).toEqual([[open, 1]]);
        expect(result.needs[0]?.chestFull).toBe(1);
    });

    test('never uses or counts the trades of hidden shops', () => {
        const hiddenCheap = offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 5 });
        const hiddenFull = { ...offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 54 }), chestFull: true };
        const open = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 5 });
        const hidden = new Set([hiddenCheap, hiddenFull]);
        const result = planBulkPurchase([{ item: 'Golden carrot', amount: 128 }], [hiddenCheap, hiddenFull, open], converter, {
            isHidden: trade => hidden.has(trade),
        });
        expect(purchasesOf(result)).toEqual([[open, 2]]);
        expect(result.needs[0]?.chestFull).toBe(0);
        expect(purchasesOf(plan([{ item: 'Golden carrot', amount: 128 }], [hiddenCheap, open]))).toEqual([[hiddenCheap, 2]]);
    });

    test('with a currency test, leaves out and counts offers paid in goods', () => {
        const isCurrency = createCurrencyTest(['Emerald', 'Diamond'], CONVERSIONS);
        const cobble = offer({ gives: [64, CARROT], takes: [64, 'COBBLESTONE'], stock: 5 });
        const mixed = offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 5 });
        const emeralds = offer({ gives: [64, CARROT], takes: [9, 'EMERALD'], stock: 5 });
        const blocks = offer({ gives: [64, CARROT], takes: [1, 'DIAMOND_BLOCK'], stock: 5 });
        const both = { ...mixed, item2: { type: 'COBBLESTONE', name: '', amount: 1 } };
        const dirt = offer({ gives: [64, CARROT], takes: [1, 'DIRT'], stock: 5 });
        const result = planBulkPurchase([{ item: 'Golden carrot', amount: 128 }], [cobble, both, dirt, emeralds, blocks], converter, { isCurrency });
        expect(purchasesOf(result)).toEqual([[emeralds, 2]]);
        // Dirt has no rate either: paid in goods is the reason that counts
        expect(result.needs[0]).toMatchObject({ paidInGoods: 3, unpriced: 0, goodsOnly: false });
        // Without the test every offer counts, the cheapest first
        expect(purchasesOf(plan([{ item: 'Golden carrot', amount: 128 }], [cobble, emeralds]))).toEqual([[cobble, 2]]);
    });

    test('uses offers paid in goods when no offer of the item is paid in currency', () => {
        const isCurrency = createCurrencyTest(['Emerald'], CONVERSIONS);
        const cobble = offer({ gives: [64, CARROT], takes: [64, 'COBBLESTONE'], stock: 1 });
        const fullEmeralds = { ...offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 54 }), chestFull: true };
        const result = planBulkPurchase([{ item: 'Golden carrot', amount: 128 }], [cobble, fullEmeralds], converter, { isCurrency });
        expect(purchasesOf(result)).toEqual([[cobble, 1]]);
        expect(result.needs[0]).toMatchObject({ paidInGoods: 0, goodsOnly: true, chestFull: 1, shortfall: 64 });
    });

    test('admin shops have unlimited stock', () => {
        const admin = offer({ gives: [16, CARROT], takes: [1, 'EMERALD'], stock: 1, owner: ADMIN_SHOP_OWNER });
        const result = plan([{ item: 'Golden carrot', amount: 1000 }], [admin]);
        expect(purchasesOf(result)).toEqual([[admin, 63]]);
        expect(result.needs[0]).toMatchObject({ received: 1008, shortfall: 0 });
    });

    test('compares offers in any currency in the reference currency, marking estimated rates', () => {
        const emeralds = offer({ gives: [64, CARROT], takes: [4, 'EMERALD_BLOCK'], stock: 1 });
        const diamonds = offer({ gives: [64, CARROT], takes: [1, 'DIAMOND'], stock: 5 });
        const coins = offer({ gives: [64, CARROT], takes: [1, 'BB_COIN'], stock: 1 });
        const dirt = offer({ gives: [64, CARROT], takes: [1, 'DIRT'], stock: 5 });

        const result = plan([{ item: 'Golden carrot', amount: 192 }], [diamonds, dirt, coins, emeralds]);
        expect(purchasesOf(result)).toEqual([[coins, 1], [emeralds, 1], [diamonds, 1]]);
        expect(result.needs[0]?.lines.map(line => line.estimated)).toEqual([true, false, false]);
        expect(result.needs[0]?.unpriced).toBe(1);
        expect(result.estimated).toBe(true);
        expect(result.totals).toEqual([{ name: 'Bb coin', amount: 1 }, { name: 'Emerald', amount: 36 }, { name: 'Diamond', amount: 1 }]);
        expect(result.referenceTotal).toBe(20 + 36 + 160);
    });

    test('reports a shortfall when the offers run out', () => {
        const only = offer({ gives: [16, CARROT], takes: [8, 'EMERALD'], stock: 3 });
        const result = plan([{ item: 'Golden carrot', amount: 1000 }], [only]);
        expect(purchasesOf(result)).toEqual([[only, 3]]);
        expect(result.needs[0]).toMatchObject({ wanted: 1000, received: 48, shortfall: 952 });
        expect(plan([{ item: 'Golden carrot', amount: 10 }], []).needs[0]).toMatchObject({ lines: [], shortfall: 10 });
    });

    test('needs share the stock of the trades they draw on', () => {
        const cheap = offer({ gives: [64, 'DIAMOND'], takes: [32, 'EMERALD'], stock: 2 });
        const blocks = offer({ gives: [1, 'DIAMOND_BLOCK'], takes: [9, 'EMERALD'], stock: 10 });
        const result = plan([{ item: 'Diamond', amount: 64 }, { item: 'Diamond block', amount: 10 }], [blocks, cheap]);

        expect(purchasesOf(result, 0)).toEqual([[cheap, 1]]);
        // 90 diamonds: the last 64 of the cheap stock, then 3 blocks
        expect(purchasesOf(result, 1)).toEqual([[cheap, 1], [blocks, 3]]);
        expect(result.needs[1]).toMatchObject({ name: 'Diamond', unitSize: 9, wanted: 90, received: 91 });
        expect(result.totals).toEqual([{ name: 'Emerald', amount: 32 + 32 + 27 }]);

        const twice = plan([{ item: 'Diamond', amount: 128 }, { item: 'Diamond', amount: 64 }], [cheap]);
        expect(twice.needs.map(need => need.shortfall)).toEqual([0, 64]);
    });

    test('matches the exact item by name or Minecraft id, including the contents of shulker boxes', () => {
        const plain = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 5 });
        const box = offer({ gives: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x GOLDEN_CARROT'] }, takes: [8, 'EMERALD'], stock: 1 });
        const renamed = offer({ gives: { type: CARROT, name: 'Lucky carrot', amount: 64 }, takes: [1, 'EMERALD'], stock: 5 });
        const mixed = offer({ gives: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x GOLDEN_CARROT', '- 64x SAND'] }, takes: [1, 'EMERALD'], stock: 5 });
        const trades = [plain, box, renamed, mixed];

        expect(findItemTrades(trades, { item: 'minecraft:golden_carrot' }, CONVERSIONS)).toEqual([plain, box]);
        expect(purchasesOf(plan([{ item: 'minecraft:golden_carrot', amount: 128 }], trades))).toEqual([[box, 1], [plain, 1]]);
        // A renamed item is found by its exact stack, not by its name
        expect(purchasesOf(plan([{ item: 'Lucky carrot', amount: 64 }], trades))).toEqual([]);
        expect(purchasesOf(plan([{ item: 'Lucky carrot', amount: 1, stack: getBulkItem(renamed, CONVERSIONS)?.stack }], trades))).toEqual([[renamed, 1]]);
    });

    test('plans nothing for no amount', () => {
        const only = offer({ gives: [16, CARROT], takes: [8, 'EMERALD'], stock: 3 });
        const result = plan([{ item: 'Golden carrot', amount: 0 }], [only]);
        expect(result.needs[0]).toMatchObject({ wanted: 0, received: 0, shortfall: 0, lines: [] });
        expect(result).toMatchObject({ referenceTotal: 0, totals: [], estimated: false, reference: 'Emerald' });
    });
});

describe('planBulkPurchase: one pile per shop and stack', () => {
    test('lots of one item in one shop share its stock', () => {
        const singles = offer({ gives: [1, 'DIAMOND'], takes: [2, 'EMERALD'], stock: 640 });
        const stacks = offer({ gives: [64, 'DIAMOND'], takes: [100, 'EMERALD'], stock: 10, besides: singles });

        // The shop holds 640 diamonds, whichever trade hands them out
        const all = plan([{ item: 'Diamond', amount: 1000 }], [singles, stacks]);
        expect(purchasesOf(all)).toEqual([[stacks, 10]]);
        expect(all.needs[0]).toMatchObject({ received: 640, shortfall: 360 });

        const some = plan([{ item: 'Diamond', amount: 100 }], [singles, stacks]);
        expect(purchasesOf(some)).toEqual([[stacks, 1], [singles, 36]]);

        // Another shop makes up for the rest
        const elsewhere = offer({ gives: [1, 'DIAMOND'], takes: [3, 'EMERALD'], stock: 500 });
        const both = plan([{ item: 'Diamond', amount: 1000 }], [singles, stacks, elsewhere]);
        expect(purchasesOf(both)).toEqual([[stacks, 10], [elsewhere, 360]]);
    });

    test('prices in two currencies at one shop share its stock', () => {
        const forEmeralds = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 3 });
        const forDiamonds = offer({ gives: [64, CARROT], takes: [1, 'DIAMOND'], stock: 3, besides: forEmeralds });
        const result = plan([{ item: 'Golden carrot', amount: 384 }], [forDiamonds, forEmeralds]);
        expect(purchasesOf(result)).toEqual([[forEmeralds, 3]]);
        expect(result.needs[0]?.shortfall).toBe(192);
    });

    test('needs share the piles too', () => {
        const singles = offer({ gives: [1, 'DIAMOND'], takes: [2, 'EMERALD'], stock: 640 });
        const stacks = offer({ gives: [64, 'DIAMOND'], takes: [100, 'EMERALD'], stock: 10, besides: singles });
        const result = plan([{ item: 'Diamond', amount: 640 }, { item: 'Diamond', amount: 1 }], [singles, stacks]);
        expect(result.needs.map(need => need.shortfall)).toEqual([0, 1]);
    });

    test('a shulker box and loose items are different piles; admin shops stay unlimited', () => {
        const box = offer({ gives: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x GOLDEN_CARROT'] }, takes: [8, 'EMERALD'], stock: 2 });
        const loose = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 5, besides: box });
        expect(purchasesOf(plan([{ item: 'Golden carrot', amount: 448 }], [box, loose]))).toEqual([[box, 2], [loose, 5]]);

        const admin = offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 1, owner: ADMIN_SHOP_OWNER });
        const adminSingles = offer({ gives: [1, CARROT], takes: [1, 'EMERALD'], stock: 1, besides: admin });
        // Their placeholder stock (1 × 64) is no limit: a third stack beats two singles
        expect(purchasesOf(plan([{ item: 'Golden carrot', amount: 130 }], [admin, adminSingles]))).toEqual([[admin, 3]]);
    });
});

describe('planBulkPurchase: item names', () => {
    test('custom names with odd spaces or underscores find their own offers', () => {
        for (const name of ['Super  pick', ' Lead space', 'Under_score pick', 'Tab\tpick']) {
            const pick = offer({ gives: { name, type: 'DIAMOND_PICKAXE', amount: 1 }, takes: [5, 'DIAMOND'], stock: 2 });
            const item = getBulkItem(pick, CONVERSIONS);
            expect(item).toBeDefined();
            const result = plan([{ item: item?.name ?? '', amount: 1, stack: item?.stack }], [pick]);
            expect(purchasesOf(result), name).toEqual([[pick, 1]]);
        }
    });

    test('the item of a tradable row always finds that row\'s trade', () => {
        const rows = [
            offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 1 }),
            offer({ gives: [3, 'DIAMOND_BLOCK'], takes: [2, 'EMERALD_BLOCK'], stock: 1 }),
            offer({ gives: { type: 'DIAMOND_SWORD', name: '', amount: 1, enchant: { sharpness: 5, unbreaking: 3 } }, takes: [1, 'DIAMOND'], stock: 1 }),
            offer({ gives: { type: 'SHULKER_BOX', name: 'Carrots!', amount: 1, lore: ['- 64x GOLDEN_CARROT', '- 64x GOLDEN_CARROT'] }, takes: [1, 'BB_COIN'], stock: 1 }),
            offer({ gives: { type: 'PAPER', name: '  Vote__Ticket  ', amount: 2 }, takes: [1, 'EMERALD'], stock: 1 }),
        ];
        for (const row of rows) {
            const item = getBulkItem(row, CONVERSIONS);
            expect(item, row.resultName).toBeDefined();
            const need = { item: item?.name ?? '', amount: 1, stack: item?.stack };
            expect(findItemTrades(rows, need, CONVERSIONS), row.resultName).toContain(row);
            expect(purchasesOf(plan([need], [row])), row.resultName).toEqual([[row, 1]]);
        }
    });
});
/**
 * Five real diamonds for 100 Emerald
 * @returns The trade
 */
const real = (): Trade => offer({ gives: [5, 'DIAMOND'], takes: [100, 'EMERALD'], stock: 10 });

describe('planBulkPurchase: only the same item', () => {

    test('a renamed item never fills a need for the item its name reads as', () => {
        const diamonds = real();
        const fake = offer({ gives: { type: 'DIRT', name: 'Diamond', amount: 5 }, takes: [10, 'EMERALD'], stock: 10 });
        expect(findItemTrades([diamonds, fake], { item: 'Diamond' }, CONVERSIONS)).toEqual([diamonds]);
        expect(purchasesOf(plan([{ item: 'Diamond', amount: 5 }], [diamonds, fake]))).toEqual([[diamonds, 1]]);
        // From the fake's own row, only the fake
        const item = getBulkItem(fake, CONVERSIONS);
        expect(purchasesOf(plan([{ item: item?.name ?? '', amount: 5, stack: item?.stack }], [diamonds, fake]))).toEqual([[fake, 1]]);
    });

    test('lore and any enchantment, cosmetic ones too, keep a stack apart from the plain item', () => {
        const plainSword = offer({ gives: [1, 'DIAMOND_SWORD'], takes: [10, 'EMERALD'], stock: 10 });
        const soulbound = offer({ gives: { type: 'DIAMOND_SWORD', name: '', amount: 1, lore: ['Soulbound'] }, takes: [100, 'EMERALD'], stock: 10 });
        const glinting = offer({ gives: { type: 'DIAMOND', name: '', amount: 5, enchant: { lure: 1 } }, takes: [10, 'EMERALD'], stock: 10 });
        const trades = [real(), plainSword, soulbound, glinting];

        expect(findItemTrades(trades, { item: 'Diamond sword' }, CONVERSIONS)).toEqual([plainSword]);
        expect(findItemTrades(trades, { item: 'Diamond' }, CONVERSIONS)).not.toContain(glinting);
        const item = getBulkItem(soulbound, CONVERSIONS);
        expect(findItemTrades(trades, { item: item?.name ?? '', stack: item?.stack }, CONVERSIONS)).toEqual([soulbound]);
        const glint = getBulkItem(glinting, CONVERSIONS);
        expect(findItemTrades(trades, { item: glint?.name ?? '', stack: glint?.stack }, CONVERSIONS)).toEqual([glinting]);
    });

    test('a custom-named block or a labelled shulker box is not the plain item, and counts as itself', () => {
        const diamonds = real();
        const named = offer({ gives: { type: 'DIAMOND_BLOCK', name: 'Diamond block', amount: 1 }, takes: [10, 'EMERALD'], stock: 10 });
        const labelled = offer({ gives: { type: 'SHULKER_BOX', name: 'Vote diamonds', amount: 1, lore: ['- 64x DIAMOND'] }, takes: [10, 'EMERALD'], stock: 10 });
        const trades = [diamonds, named, labelled];
        expect(findItemTrades(trades, { item: 'Diamond' }, CONVERSIONS)).toEqual([diamonds]);
        expect(findItemTrades(trades, { item: 'Diamond block' }, CONVERSIONS)).toEqual([diamonds]);

        const block = getBulkItem(named, CONVERSIONS);
        const result = plan([{ item: block?.name ?? '', amount: 2, stack: block?.stack }], trades);
        expect(purchasesOf(result)).toEqual([[named, 2]]);
        expect(result.needs[0]).toMatchObject({ unitSize: 1, wanted: 2, received: 2 });
    });
});
