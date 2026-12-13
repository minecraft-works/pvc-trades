import { describe, expect, test } from 'vitest';

import type { CartItem } from '../cart/cart-item.js';
import { ADMIN_SHOP_OWNER } from '../constants/game.js';
import { processTrade } from '../library.js';
import { createHiddenShopMatcher } from '../search/hidden-shops.js';
import { getTradeKey } from '../trade-key.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { CurrencyGraph } from '../valuation/currency-graph.js';
import { createCurrencyTest, type RateSource } from './bulk-rates.js';
import { applySwaps, type CheaperCart, type CheaperCartInput, countStops, findCheaperCart, getCartNeeds, getPurchaseLines } from './cheaper-cart.js';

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
    /** A trade of the same shop as this one */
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

/**
 * Diamond and Emerald have tight rates (1 Diamond = 160 Emerald), a coin only
 * a composed rate (20 Emerald), sand only an emerald value, dirt nothing
 * @returns The rates
 */
function rates(): RateSource {
    const mids: Readonly<Record<string, number>> = { 'bb coin|emerald': 20, 'bb coin|diamond': 0.125 };
    const currencies: CurrencyGraph = {
        currencies: ['Diamond', 'Emerald', 'Bb coin'],
        quote: (item, currency) => {
            const mid = mids[`${item.toLowerCase()}|${currency.toLowerCase()}`];
            return mid === undefined ? undefined : { mid, buy: mid, sell: mid, via: [], crossed: false };
        },
    };
    const values: Readonly<Record<string, number>> = { Emerald: 1, Diamond: 160, Sand: 0.05 };
    return { currencies, tightRates: new Map([['emerald', 1], ['diamond', 160]]), getValue: name => values[name] };
}

const line = (trade: Trade, quantity: number): CartItem => ({ trade, quantity });

/**
 * Compare a cart with the current trades
 * @param items - The cart
 * @param trades - The current trades; the cart's trades are looked up among them by key
 * @param options - Excluded trades, what counts as money
 * @returns The cheaper cart, if any
 */
function compare(items: readonly CartItem[], trades: readonly Trade[], options: Pick<CheaperCartInput, 'isCurrency' | 'isExcluded'> = {}): CheaperCart | undefined {
    const byKey = new Map(trades.map(trade => [getTradeKey(trade), trade]));
    return findCheaperCart({ ...options, items, trades, getTrade: key => byKey.get(key), rates: rates(), blockConversions: CONVERSIONS });
}

/**
 * The suggested trades and purchases of each swap
 * @param cheaper - The cheaper cart
 * @returns Per swap, trade and purchases of each plan line
 */
const suggestedOf = (cheaper: CheaperCart | undefined): readonly (readonly (readonly [Trade, number])[])[] =>
    cheaper?.swaps.map(swap => swap.suggested.lines.map(planned => [planned.trade, planned.purchases] as const)) ?? [];

describe('getCartNeeds', () => {
    test('sums the lines of one item in base units, in cart order, and skips mixes and empty lines', () => {
        const blocks = offer({ gives: [2, 'DIAMOND_BLOCK'], takes: [1, 'EMERALD'], stock: 5 });
        const carrots = offer({ gives: [32, CARROT], takes: [1, 'EMERALD'], stock: 5 });
        const diamonds = offer({ gives: [10, 'DIAMOND'], takes: [1, 'EMERALD'], stock: 5 });
        const box = offer({ gives: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x DIAMOND'] }, takes: [1, 'EMERALD'], stock: 5 });
        const mixed = offer({ gives: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x DIAMOND', '- 64x SAND'] }, takes: [1, 'EMERALD'], stock: 5 });
        const removed = offer({ gives: [5, 'SAND'], takes: [1, 'EMERALD'], stock: 5 });

        const needs = getCartNeeds([line(blocks, 3), line(carrots, 2), line(diamonds, 1), line(box, 1), line(mixed, 1), line(removed, 0)], CONVERSIONS);
        expect(needs.map(need => [need.item, need.amount, need.lines.length])).toEqual([['Diamond', 54 + 10 + 64, 3], ['Golden carrot', 64, 1]]);
    });

    test('given what counts as money, leaves out sales: goods handed over for money', () => {
        const isCurrency = createCurrencyTest(['Diamond', 'Emerald'], CONVERSIONS);
        const sale = offer({ gives: [1, 'DIAMOND'], takes: [64, CARROT], stock: 5 });
        const exchange = offer({ gives: [1, 'DIAMOND'], takes: [150, 'EMERALD'], stock: 5 });
        const purchase = offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 5 });
        const cart = [line(sale, 2), line(exchange, 1), line(purchase, 1)];
        expect(getCartNeeds(cart, CONVERSIONS, isCurrency).map(need => [need.item, need.amount])).toEqual([['Diamond', 1], ['Golden carrot', 64]]);
        expect(getCartNeeds(cart, CONVERSIONS).map(need => [need.item, need.amount])).toEqual([['Diamond', 3], ['Golden carrot', 64]]);
    });
});

describe('findCheaperCart', () => {
    test('never suggests a cheaper way to get the money a sale brings in', () => {
        const isCurrency = createCurrencyTest(['Diamond', 'Emerald'], CONVERSIONS);
        const sale = offer({ gives: [1, 'DIAMOND'], takes: [64, CARROT], stock: 5 });
        const cheapDiamonds = offer({ gives: [1, 'DIAMOND'], takes: [10, 'EMERALD'], stock: 100 });
        // Sold out now: a purchase like it would be swapped to fix it
        expect(compare([line(sale, 3)], [{ ...sale, stock: 0 }, cheapDiamonds])?.swaps).toHaveLength(1);
        expect(compare([line(sale, 3)], [{ ...sale, stock: 0 }, cheapDiamonds], { isCurrency })).toBeUndefined();
    });

    test('suggests the cheaper shop for an item the cart buys dearly', () => {
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const cheap = offer({ gives: [64, CARROT], takes: [40, 'EMERALD'], stock: 10 });

        const cheaper = compare([line(dear, 2)], [dear, cheap]);
        expect(suggestedOf(cheaper)).toEqual([[[cheap, 2]]]);
        expect(cheaper).toMatchObject({ reference: 'Emerald', saving: 48, estimated: false, unavailable: 0, stops: { before: 1, after: 1 } });
        expect(cheaper?.savingShare).toBeCloseTo(48 / 128);
        expect(cheaper?.swaps[0]).toMatchObject({ name: 'Golden carrot', wanted: 128, fixes: false, stopChange: 0 });
        expect(cheaper?.swaps[0]?.current).toMatchObject({ value: 128, totals: [{ name: 'Emerald', amount: 128 }], shortfall: 0 });
        expect(cheaper?.swaps[0]?.suggested).toMatchObject({ value: 80, totals: [{ name: 'Emerald', amount: 80 }], received: 128, shortfall: 0 });
    });

    test('suggests nothing when the cart is already the cheapest, or saves too little', () => {
        const best = offer({ gives: [64, CARROT], takes: [40, 'EMERALD'], stock: 10 });
        const almost = offer({ gives: [64, CARROT], takes: [41, 'EMERALD'], stock: 10 });
        expect(compare([line(best, 2)], [best, almost])).toBeUndefined();
        // 2 of 82 Emerald is under 5 %
        expect(compare([line(almost, 2)], [best, almost])).toBeUndefined();
        // 6 % but less than one Diamond, the currency the cart pays in
        const inDiamond = offer({ gives: [64, 'QUARTZ'], takes: [1, 'DIAMOND'], stock: 10 });
        const inEmerald = offer({ gives: [64, 'QUARTZ'], takes: [150, 'EMERALD'], stock: 10 });
        expect(compare([line(inDiamond, 10)], [inDiamond, inEmerald])).toBeUndefined();
        expect(compare([], [best])).toBeUndefined();
    });

    test('plans all lines of one item together and fewer stops count', () => {
        const a = offer({ gives: [16, CARROT], takes: [16, 'EMERALD'], stock: 10 });
        const b = offer({ gives: [32, CARROT], takes: [30, 'EMERALD'], stock: 10 });
        const cheap = offer({ gives: [64, CARROT], takes: [32, 'EMERALD'], stock: 10 });

        const cheaper = compare([line(a, 2), line(b, 3)], [a, b, cheap]);
        expect(suggestedOf(cheaper)).toEqual([[[cheap, 2]]]);
        expect(cheaper?.swaps[0]).toMatchObject({ wanted: 128, stopChange: -1 });
        expect(cheaper).toMatchObject({ saving: 122 - 64, stops: { before: 2, after: 1 } });
    });

    test('trades of one shop share their pile, in the plan as in the cart', () => {
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const stack = offer({ gives: [64, CARROT], takes: [32, 'EMERALD'], stock: 1 });
        // 2 × 32 = the same 64 carrots as the stack above
        const half = offer({ gives: [32, CARROT], takes: [16, 'EMERALD'], stock: 2, besides: stack });

        const cheaper = compare([line(dear, 2)], [dear, stack, half]);
        // Not also the stack: the two halves took its 64 carrots
        expect(suggestedOf(cheaper)).toEqual([[[half, 2], [dear, 1]]]);
        expect(cheaper?.saving).toBe(32);
    });

    test('compares mixed currencies in the cart\'s currency, with estimated rates marked', () => {
        const inDiamond = offer({ gives: [64, 'QUARTZ'], takes: [1, 'DIAMOND'], stock: 10 });
        const inEmerald = offer({ gives: [64, 'QUARTZ'], takes: [80, 'EMERALD'], stock: 10 });
        const firm = compare([line(inDiamond, 4)], [inDiamond, inEmerald]);
        expect(firm).toMatchObject({ reference: 'Diamond', saving: 2, estimated: false });
        expect(firm?.swaps[0]?.suggested.totals).toEqual([{ name: 'Emerald', amount: 320 }]);

        const inCoins = offer({ gives: [64, 'QUARTZ'], takes: [4, 'BB_COIN'], stock: 10 });
        const estimate = compare([line(inDiamond, 4)], [inDiamond, inCoins]);
        expect(estimate).toMatchObject({ reference: 'Diamond', saving: 2, estimated: true });
        expect(estimate?.swaps[0]?.suggested.estimated).toBe(true);
    });

    test('leaves out offers without a rate, and does not price cart lines without one', () => {
        const inDirt = offer({ gives: [64, 'QUARTZ'], takes: [1, 'DIRT'], stock: 10 });
        const inEmerald = offer({ gives: [64, 'QUARTZ'], takes: [80, 'EMERALD'], stock: 10 });
        expect(compare([line(inEmerald, 1)], [inDirt, inEmerald])).toBeUndefined();
        expect(compare([line(inDirt, 1)], [inDirt, inEmerald])).toBeUndefined();
    });

    test('admin shops are unlimited, in the plan and in the cart', () => {
        const admin = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 1, owner: ADMIN_SHOP_OWNER });
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        expect(suggestedOf(compare([line(dear, 5)], [admin, dear]))).toEqual([[[admin, 5]]]);
        // The cart's 20 purchases are not "short" for an admin shop's placeholder stock
        expect(compare([line(admin, 20)], [admin, dear])).toBeUndefined();
    });

    test('replaces cart lines that cannot be made any more, even at a higher price', () => {
        const cheap = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 10 });
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const soldOut = { ...cheap, stock: 0 };

        const fixed = compare([line(cheap, 2)], [soldOut, dear]);
        expect(suggestedOf(fixed)).toEqual([[[dear, 2]]]);
        expect(fixed).toMatchObject({ saving: -96, unavailable: 1 });
        expect(fixed?.swaps[0]).toMatchObject({ fixes: true, current: { unavailable: 1, shortfall: 128 } });

        expect(compare([line(cheap, 2)], [{ ...cheap, chestFull: true }, dear])?.unavailable).toBe(1);
        expect(compare([line(cheap, 2)], [dear])?.unavailable).toBe(1);
        // Less stock than the cart wants: the rest comes from elsewhere
        expect(suggestedOf(compare([line(cheap, 2)], [{ ...cheap, stock: 1 }, dear]))).toEqual([[[{ ...cheap, stock: 1 }, 1], [dear, 1]]]);
        // Nothing else to buy: nothing to suggest
        expect(compare([line(cheap, 2)], [soldOut])).toBeUndefined();
    });

    test('never swaps an item for one that only looks like it', () => {
        const diamonds = offer({ gives: [5, 'DIAMOND'], takes: [100, 'EMERALD'], stock: 10 });
        const fake = offer({ gives: { type: 'DIRT', name: 'Diamond', amount: 5 }, takes: [10, 'EMERALD'], stock: 10 });
        expect(compare([line(diamonds, 1)], [diamonds, fake])).toBeUndefined();
        expect(compare([line(fake, 1)], [diamonds, fake])).toBeUndefined();

        const soulbound = offer({ gives: { type: 'DIAMOND_SWORD', name: '', amount: 1, lore: ['Soulbound'] }, takes: [100, 'EMERALD'], stock: 10 });
        const plainSword = offer({ gives: [1, 'DIAMOND_SWORD'], takes: [10, 'EMERALD'], stock: 10 });
        const glinting = offer({ gives: { type: 'DIAMOND_SWORD', name: '', amount: 1, enchant: { lure: 1 } }, takes: [10, 'EMERALD'], stock: 10 });
        const namedBlock = offer({ gives: { type: 'DIAMOND_BLOCK', name: 'Diamond block', amount: 1 }, takes: [1, 'EMERALD'], stock: 10 });
        expect(compare([line(soulbound, 1)], [soulbound, plainSword, glinting])).toBeUndefined();
        expect(compare([line(plainSword, 1)], [plainSword, glinting])).toBeUndefined();
        expect(compare([line(diamonds, 2)], [diamonds, namedBlock])).toBeUndefined();

        // The very same stack elsewhere is a fair swap
        const sameSoulbound = offer({ gives: { type: 'DIAMOND_SWORD', name: '', amount: 1, lore: ['Soulbound'] }, takes: [50, 'EMERALD'], stock: 10 });
        expect(suggestedOf(compare([line(soulbound, 1)], [soulbound, plainSword, sameSoulbound]))).toEqual([[[sameSoulbound, 1]]]);
    });

    test('never suggests excluded trades', () => {
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const cheap = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 10 });
        expect(compare([line(dear, 1)], [dear, cheap], { isExcluded: trade => trade === cheap })).toBeUndefined();
    });

    test('suggests only offers paid in money, as the bulk planner does, unless the item is only sold for goods', () => {
        const isCurrency = createCurrencyTest(['Emerald', 'Diamond'], CONVERSIONS);
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        // 64 Sand is worth about 3 Emerald: the cheapest, but paid in goods
        const inSand = offer({ gives: [64, CARROT], takes: [64, 'SAND'], stock: 10 });
        const cheap = offer({ gives: [64, CARROT], takes: [32, 'EMERALD'], stock: 10 });
        expect(suggestedOf(compare([line(dear, 1)], [dear, inSand, cheap]))).toEqual([[[inSand, 1]]]);
        expect(suggestedOf(compare([line(dear, 1)], [dear, inSand, cheap], { isCurrency }))).toEqual([[[cheap, 1]]]);
        expect(compare([line(dear, 1)], [dear, inSand], { isCurrency })).toBeUndefined();

        // Nobody sells quartz for money: the cheaper goods offer is still suggested
        const dearGoods = offer({ gives: [64, 'QUARTZ'], takes: [640, 'SAND'], stock: 10 });
        const cheapGoods = offer({ gives: [64, 'QUARTZ'], takes: [64, 'SAND'], stock: 10 });
        expect(suggestedOf(compare([line(dearGoods, 1)], [dearGoods, cheapGoods], { isCurrency }))).toEqual([[[cheapGoods, 1]]]);
    });

    test('never suggests the shops the player hid, but the next cheapest', () => {
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const cheapest = offer({ gives: [64, CARROT], takes: [8, 'EMERALD'], stock: 10, owner: 'Hidden Ann' });
        const cheap = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 10 });
        const isHidden = createHiddenShopMatcher([{ kind: 'owner', owner: 'hidden ann' }]);
        expect(suggestedOf(compare([line(dear, 1)], [dear, cheapest, cheap], { isExcluded: isHidden }))).toEqual([[[cheap, 1]]]);
    });

    test('plans each item of the cart once, from shared stock, and keeps the items with no better offer', () => {
        const dearDiamonds = offer({ gives: [9, 'DIAMOND'], takes: [9, 'EMERALD_BLOCK'], stock: 10 });
        const dearBlocks = offer({ gives: [1, 'DIAMOND_BLOCK'], takes: [10, 'EMERALD_BLOCK'], stock: 10 });
        const cheapDiamonds = offer({ gives: [9, 'DIAMOND'], takes: [5, 'EMERALD_BLOCK'], stock: 1 });
        const sand = offer({ gives: [64, 'SAND'], takes: [1, 'EMERALD'], stock: 10 });
        const items = [line(dearDiamonds, 1), line(sand, 1), line(dearBlocks, 1)];

        const cheaper = compare(items, [dearDiamonds, dearBlocks, cheapDiamonds, sand]);
        // One need of 18 Diamond: the cheap 9 once, then the dear 9
        expect(suggestedOf(cheaper)).toEqual([[[cheapDiamonds, 1], [dearDiamonds, 1]]]);
        expect(cheaper?.saving).toBe(171 - 126);
        expect(applySwaps(items, cheaper?.swaps ?? []).map(item => [item.trade, item.quantity])).toEqual([[cheapDiamonds, 1], [dearDiamonds, 1], [sand, 1]]);
    });
});

describe('applySwaps', () => {
    test('puts the plan in place of the item\'s first line, makes one swap at a time and keeps the cart it was given', () => {
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const other = offer({ gives: [64, CARROT], takes: [60, 'EMERALD'], stock: 10 });
        const cheap = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 10 });
        const sand = offer({ gives: [64, 'SAND'], takes: [9, 'EMERALD'], stock: 10 });
        const cheapSand = offer({ gives: [64, 'SAND'], takes: [1, 'EMERALD'], stock: 10 });
        const items = [line(sand, 1), line(dear, 1), line(cheap, 0), line(other, 2)];
        const before = structuredClone(items);

        const cheaper = compare(items, [dear, other, cheap, sand, cheapSand]);
        const [sandSwap, carrotSwap] = cheaper?.swaps ?? [];
        expect(cheaper?.swaps.map(swap => swap.name)).toEqual(['Sand', 'Golden carrot']);
        const one = applySwaps(items, carrotSwap ? [carrotSwap] : []);
        expect(one.map(item => [item.trade, item.quantity])).toEqual([[sand, 1], [cheap, 3]]);
        expect(sandSwap?.stopChange).toBe(0);

        const all = applySwaps(items, cheaper?.swaps ?? []);
        expect(all.map(item => [item.trade, item.quantity])).toEqual([[cheapSand, 1], [cheap, 3]]);
        for (const item of all) { item.quantity = 99; }
        // The cart it was given restores it exactly (Undo)
        expect(items).toEqual(before);
        expect(items.map(item => item.trade)).toEqual([sand, dear, cheap, other]);
    });

    test('the swapped lines keep their place in the route order', () => {
        const dear = offer({ gives: [64, CARROT], takes: [64, 'EMERALD'], stock: 10 });
        const cheap = offer({ gives: [64, CARROT], takes: [16, 'EMERALD'], stock: 10 });
        const sand = offer({ gives: [64, 'SAND'], takes: [9, 'EMERALD'], stock: 10 });
        const items = [line(dear, 1), { ...line(sand, 1), step: 0 }];

        const cheaper = compare(items, [dear, cheap, sand]);
        expect(applySwaps(items, cheaper?.swaps ?? []).map(item => [item.trade, item.step])).toEqual([[cheap, undefined], [sand, 0]]);
    });

    test('leaves the steps of a flip or trade chain alone: they are no purchases', () => {
        const buysCarrots = offer({ gives: [64, CARROT], takes: [1, 'DIAMOND'], stock: 10 });
        const sellsCarrots = offer({ gives: [1, 'DIAMOND_BLOCK'], takes: [64, CARROT], stock: 10 });
        const buysSand = offer({ gives: [64, 'SAND'], takes: [9, 'EMERALD'], stock: 10 });
        const cheapCarrots = offer({ gives: [64, CARROT], takes: [1, 'EMERALD'], stock: 10 });
        const cheapSand = offer({ gives: [64, 'SAND'], takes: [1, 'EMERALD'], stock: 10 });
        const flip = [line(buysCarrots, 1), line(sellsCarrots, 1)];

        expect(getPurchaseLines(flip, CONVERSIONS)).toEqual([]);
        expect(compare(flip, [buysCarrots, sellsCarrots, cheapCarrots])).toBeUndefined();
        // A purchase next to it is still compared: it pays with emeralds, which the flip neither gives nor takes
        const cheaper = compare([...flip, line(buysSand, 1)], [buysCarrots, sellsCarrots, buysSand, cheapCarrots, cheapSand]);
        expect(cheaper?.swaps.map(swap => swap.name)).toEqual(['Sand']);
        // Paid with diamonds, which the flip gives (as a block), it is a step of the sequence too
        const withDiamonds = offer({ gives: [64, 'SAND'], takes: [1, 'DIAMOND'], stock: 10 });
        expect(getPurchaseLines([...flip, line(withDiamonds, 1)], CONVERSIONS)).toEqual([]);
    });

    test('countStops counts the shops of lines with a quantity', () => {
        const a = offer({ gives: [1, 'SAND'], takes: [1, 'EMERALD'], stock: 1 });
        const sameShop = offer({ gives: [1, 'DIRT'], takes: [1, 'EMERALD'], stock: 1, besides: a });
        const b = offer({ gives: [1, 'SAND'], takes: [1, 'EMERALD'], stock: 1 });
        expect(countStops([line(a, 1), line(sameShop, 2), line(b, 0)])).toBe(1);
    });
});
