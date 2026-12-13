import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import type { BulkPlanLine } from './bulk-plan.js';
import type { CartSwap } from './cheaper-cart.js';
import {
    describeStopChange, describeSwapChip, describeSwapItem, describeSwapSide, getSuggestionKey, summarizeCheaperCart, swapAllLabel,
} from './cheaper-cart-summary.js';

const CONVERSIONS: Readonly<BlockConversions> = { 'diamond block': { base: 'diamond', multiplier: 9 } };

const ELYTRA: Item = { type: 'ELYTRA', name: '', amount: 1, enchant: { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 } };

let shops = 0;

/**
 * A trade at a shop of its own
 * @param gives - What it sells
 * @param shop - Shop name and owner
 * @param shop.name - Shop name, if any
 * @param shop.owner - Owner
 * @returns The trade
 */
function trade(gives: Item, shop: { readonly name?: string; readonly owner: string }): Trade {
    shops++;
    return processTrade(
        { resultItem: gives, stock: 10, item1: { type: 'EMERALD', name: '', amount: 1 } },
        { location: `${String(shops * 100)}.0, 64.0, 0.0`, shopName: shop.name, shopOwner: shop.owner, world: 'World', recipes: [] },
        []
    );
}

const planLine = (sold: Trade, purchases: number): BulkPlanLine => ({
    purchases, trade: sold, unitsPerPurchase: 1, costPerPurchase: [], valuePerPurchase: 0, estimated: false,
});

const banished = trade(ELYTRA, { name: 'TheBanished Shop', owner: 'TheBanished' });
const enchant = trade(ELYTRA, { name: 'enchant', owner: 'xNightyy' });

/**
 * An Elytra swap: 32 Inactivity ticket now, about 19 suggested
 * @param overrides - What differs
 * @returns The swap
 */
function swap(overrides: Partial<CartSwap> = {}): CartSwap {
    return {
        name: 'Elytra [mending 1, unbreaking 3]',
        wanted: 1,
        current: { lines: [{ trade: banished, quantity: 1 }], totals: [{ name: 'Inactivity ticket', amount: 32 }], value: 32, estimated: false, unavailable: 0, shortfall: 0 },
        suggested: { lines: [planLine(enchant, 1)], totals: [{ name: 'Diamond', amount: 63 }], value: 19.2, estimated: true, received: 1, shortfall: 0 },
        saving: 12.8,
        fixes: false,
        stopChange: 0,
        ...overrides,
    };
}

/**
 * A swap that replaces lines which can't be bought in full
 * @param saving - What it saves (below 0: costs more)
 * @returns The swap
 */
const fix = (saving: number | undefined): CartSwap => swap({
    saving, fixes: true, current: { ...swap().current, unavailable: 1, shortfall: 1, estimated: false }, suggested: { ...swap().suggested, estimated: false },
});

describe('summarizeCheaperCart', () => {
    test('says the saving as a share of what the swapped items cost now, ≈ when a rate is an estimate', () => {
        expect(summarizeCheaperCart([swap()])).toEqual({ fixes: false, text: 'Save ≈ 40 % on 1 item' });
        const firm = swap({ suggested: { ...swap().suggested, estimated: false }, saving: 16, current: { ...swap().current, value: 64 } });
        expect(summarizeCheaperCart([firm, firm]).text).toBe('Save 25 % on 2 items');
        // (16 + 12.8) of (64 + 32)
        expect(summarizeCheaperCart([firm, swap()]).text).toBe('Save ≈ 30 % on 2 items');
        expect(summarizeCheaperCart([]).text).toBe('Save on 0 items');
    });

    test('puts the items that can\'t be bought in full first', () => {
        expect(summarizeCheaperCart([fix(-5), fix(2)])).toEqual({ fixes: true, text: "2 items can't be bought in full" });
        expect(summarizeCheaperCart([fix(-5), swap(), swap()])).toEqual({ fixes: true, text: "1 item can't be bought in full · 2 cheaper" });
    });
});

describe('describeSwapItem', () => {
    test('names an enchanted item as the table does, with how many', () => {
        expect(describeSwapItem(swap(), CONVERSIONS)).toEqual({ name: '1 Elytra', enchantments: 'Mending · Unb III', enchantmentsTitle: 'Enchantments: Mending, Unbreaking III' });
    });

    test('names a plain item by its name, in base units', () => {
        const carrots = trade({ type: 'GOLDEN_CARROT', name: '', amount: 64 }, { owner: 'Farmer' });
        const plain = describeSwapItem({ name: 'Golden carrot', wanted: 128, current: { ...swap().current, lines: [{ trade: carrots, quantity: 2 }] } }, CONVERSIONS);
        expect(plain).toEqual({ name: '128 Golden carrot', enchantments: undefined, enchantmentsTitle: undefined });
    });
});

describe('describeSwapSide', () => {
    test('names the shops, by owner when they have no name, and the cost as it is paid', () => {
        const farmer = trade({ type: 'SAND', name: '', amount: 1 }, { owner: 'Farmer' });
        const nameless = trade({ type: 'SAND', name: '', amount: 1 }, { name: '  ', owner: 'Digger' });
        expect(describeSwapSide({ trades: [enchant], totals: [{ name: 'Diamond', amount: 63 }] }, CONVERSIONS)).toEqual({ shops: 'enchant', cost: '7 Diamond block' });
        expect(describeSwapSide({ trades: [banished, farmer, banished, nameless], totals: [{ name: 'Diamond', amount: 2 }, { name: 'Emerald', amount: 5 }] }, CONVERSIONS))
            .toEqual({ shops: 'TheBanished Shop, Farmer +1', cost: '2 Diamond + 5 Emerald' });
    });
});

describe('describeSwapChip', () => {
    test('shows the saving in per cent; the amount and what ≈ means go in the tooltip', () => {
        expect(describeSwapChip(swap(), 'Inactivity ticket')).toEqual({
            kind: 'saving', text: '≈ −40 %', title: 'Saves ≈ 13 Inactivity ticket (≈: an exchange rate behind this is an estimate)',
        });
        const firm = swap({ suggested: { ...swap().suggested, estimated: false } });
        expect(describeSwapChip(firm, 'Inactivity ticket')).toEqual({ kind: 'saving', text: '−40 %', title: 'Saves 13 Inactivity ticket' });
    });

    test('says when the cart\'s lines can\'t be bought in full, and what the change costs', () => {
        expect(describeSwapChip(fix(-12), 'Emerald')).toEqual({
            kind: 'fix', text: "can't buy in full", title: '1 trade sold out, chest full or gone. The suggestion costs 12 Emerald more',
        });
        expect(describeSwapChip(fix(5), 'Emerald').title).toBe('1 trade sold out, chest full or gone. The suggestion costs 5 Emerald less');
        const short = swap({ ...fix(undefined), suggested: { ...swap().suggested, shortfall: 3 } });
        expect(describeSwapChip(short, 'Emerald').title).toBe('1 trade sold out, chest full or gone. Still 3 short');
        const estimated = swap({ ...fix(-1), suggested: { ...swap().suggested, estimated: true } });
        expect(describeSwapChip(estimated, 'Emerald').title).toBe('1 trade sold out, chest full or gone. The suggestion costs ≈ 1 Emerald more (≈: an exchange rate behind this is an estimate)');
    });
});

describe('describeStopChange', () => {
    test('says only a change', () => {
        expect(describeStopChange(0)).toBeUndefined();
        expect(describeStopChange(1)).toBe('+1 stop');
        expect(describeStopChange(-2)).toBe('−2 stops');
    });
});

describe('swapAllLabel', () => {
    test('says "all" only for several', () => {
        expect(swapAllLabel(1)).toBe('Swap 1 item');
        expect(swapAllLabel(3)).toBe('Swap all 3 items');
    });
});

describe('getSuggestionKey', () => {
    test('changes when the suggested trades or purchases change, not with anything else', () => {
        const key = getSuggestionKey({ swaps: [swap()] });
        expect(getSuggestionKey({ swaps: [swap({ saving: 1 })] })).toBe(key);
        expect(getSuggestionKey({ swaps: [swap({ suggested: { ...swap().suggested, lines: [planLine(enchant, 2)] } })] })).not.toBe(key);
        expect(getSuggestionKey({ swaps: [swap({ suggested: { ...swap().suggested, lines: [planLine(banished, 1)] } })] })).not.toBe(key);
    });
});
