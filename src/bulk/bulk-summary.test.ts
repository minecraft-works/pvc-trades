import { describe, expect, test } from 'vitest';

import { describeEnchantments } from '../enchantments.js';
import { processTrade } from '../library.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { type BulkPlan, type BulkPlanLine, planBulkPurchase } from './bulk-plan.js';
import { type CurrencyConverter, getCostComponents } from './bulk-rates.js';
import { describeAnnouncement, describeBulkItem, describePlanTotal, describeShop, describeShortfall, describeSkipped, groupByShop, nameShops, summarizeNeed } from './bulk-summary.js';

const CONVERSIONS: Readonly<BlockConversions> = {
    'diamond block': { base: 'diamond', multiplier: 9 },
    'emerald block': { base: 'emerald', multiplier: 9 },
};

const item = (amount: number, type: string): Item => ({ type, amount, name: '' });

/**
 * A trade at a shop
 * @param gives - What it sells
 * @param costs - What it takes, one or two items
 * @param at - X of the shop, so trades with the same X are one shop
 * @returns The trade
 */
function trade(gives: Item, costs: readonly Item[], at = 0): Trade {
    const [item1 = item(1, 'EMERALD'), item2] = costs;
    return processTrade(
        { resultItem: gives, stock: 100, item1, ...(item2 && { item2 }) },
        { location: `${String(at)}.0, 64.0, 0.0`, shopOwner: `Owner ${String(at)}`, world: 'World', recipes: [] },
        []
    );
}

const line = (sold: Trade, purchases: number, unitsPerPurchase: number): BulkPlanLine => ({
    purchases, unitsPerPurchase, trade: sold, costPerPurchase: getCostComponents(sold, CONVERSIONS) ?? [], valuePerPurchase: 0, estimated: false,
});

describe('describeBulkItem', () => {
    test('names an enchanted item as the table does, never by its valuation name', () => {
        const enchantments = describeEnchantments([{ type: 'ELYTRA', name: '', amount: 1, enchant: { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 } }]);
        const elytra = { name: 'Elytra [mending 1, unbreaking 3]', type: 'ELYTRA', stack: 'stack:elytra' };
        expect(describeBulkItem(elytra, [{ resultName: 'Elytra', resultLabel: undefined, enchantments }])).toEqual({
            name: 'Elytra',
            enchantments: 'Mending · Unb III',
            enchantmentsTitle: 'Enchantments: Mending, Unbreaking III',
        });
        expect(describeBulkItem(elytra, []).name).toBe('Elytra');
    });

    test('names a plain item by its name, and a labelled box with its label', () => {
        expect(describeBulkItem({ name: 'Diamond', type: 'DIAMOND' }, [{ resultName: 'Shulker box', resultLabel: 'x', enchantments: [] }]))
            .toEqual({ name: 'Diamond', enchantments: undefined, enchantmentsTitle: undefined });
        expect(describeBulkItem({ name: 'Shulker box', type: 'SHULKER_BOX', stack: 'stack:box' }, [{ resultName: 'Shulker box', resultLabel: 'mending', enchantments: [] }]).name)
            .toBe('Shulker box “mending”');
        expect(describeBulkItem({ name: 'Dirt “Diamond”', type: 'DIRT', stack: 'stack:dirt' }, [{ resultName: 'Diamond', resultTypeName: 'Dirt', resultLabel: 'Diamond', enchantments: [] }]).name)
            .toBe('Dirt “Diamond”');
    });
});

describe('groupByShop and describeShop', () => {
    test('a lot: the cost in the trade\'s own currency, purchases × price and what they give', () => {
        const stacks = trade(item(64, 'GOLDEN_CARROT'), [item(7, 'DIAMOND_BLOCK')]);
        expect(describeShop({ trade: stacks, lines: [line(stacks, 2, 64)] }, { unitSize: 1 }, CONVERSIONS))
            .toEqual({ cost: '14 Diamond block', each: '2 × 7', gets: 'gets 128' });
    });

    test('says nothing of what one item a purchase gives, and keeps both cost items', () => {
        const single = trade(item(1, 'ELYTRA'), [item(1, 'EMERALD_BLOCK'), item(9, 'EMERALD')]);
        expect(describeShop({ trade: single, lines: [line(single, 2, 1)] }, { unitSize: 1 }, CONVERSIONS))
            .toEqual({ cost: '2 Emerald block + 18 Emerald', each: '2 × (1 Emerald block + 9 Emerald)', gets: undefined });
    });

    test('puts the trades of one shop location in one row, their costs summed per currency', () => {
        const ones = trade(item(1, 'DIAMOND'), [item(3, 'EMERALD')], 100);
        const other = trade(item(1, 'DIAMOND'), [item(4, 'EMERALD')], 200);
        const nines = trade(item(1, 'DIAMOND_BLOCK'), [item(3, 'EMERALD_BLOCK'), item(3, 'EMERALD')], 100);
        const shops = groupByShop([line(ones, 5, 1), line(other, 1, 1), line(nines, 2, 9)]);
        expect(shops.map(shop => [shop.trade, shop.lines.length])).toEqual([[ones, 2], [other, 1]]);
        // 5 × 3 + 2 × 30 = 75 Emerald
        expect(describeShop(shops[0] ?? { trade: ones, lines: [] }, { unitSize: 1 }, CONVERSIONS)).toEqual({ cost: '8 Emerald block + 3 Emerald', each: '2 lots', gets: 'gets 23' });
    });
});

describe('nameShops', () => {
    const at = { x: -87, y: 68, z: 90 };

    test('puts the owner under the name, the coordinates when there is no owner, and nothing under an owner alone', () => {
        expect(nameShops([
            { ...at, shopName: 'Sell Wood', shopOwner: '.PlayerOne' },
            { ...at, shopName: 'Wood', shopOwner: undefined },
            { ...at, shopName: '', shopOwner: 'Crafter' },
            { ...at, shopName: undefined, shopOwner: undefined },
        ])).toEqual([
            { name: 'Sell Wood', detail: '.PlayerOne' },
            { name: 'Wood', detail: '-87, 68, 90' },
            { name: 'Crafter', detail: undefined },
            { name: '-87, 68, 90', detail: undefined },
        ]);
    });

    test('tells the places of a chain apart by their coordinates', () => {
        const chain = { shopName: 'Currency conversion', shopOwner: '.PlayerTwo' };
        expect(nameShops([{ ...chain, x: 56, y: 71, z: 3857 }, { ...chain, x: -3652, y: 63, z: 5770 }, { ...at, shopName: '', shopOwner: 'Crafter' }])).toEqual([
            { name: 'Currency conversion', detail: '.PlayerTwo · 56, 3857' },
            { name: 'Currency conversion', detail: '.PlayerTwo · -3652, 5770' },
            { name: 'Crafter', detail: undefined },
        ]);
    });
});

const totalOf = (totals: BulkPlan['totals'], estimated: boolean): Pick<BulkPlan, 'totals' | 'referenceTotal' | 'reference' | 'estimated'> =>
    ({ totals, estimated, reference: 'Diamond', referenceTotal: 162 });

describe('describePlanTotal', () => {
    test('one currency is the total as paid, in blocks and the rest', () => {
        expect(describePlanTotal(totalOf([{ name: 'Diamond', amount: 129 }], false), CONVERSIONS)).toEqual({ total: '14 Diamond block + 3 Diamond', detail: undefined, title: undefined });
    });

    test('two currencies get one line in the reference currency, ≈ when estimated', () => {
        const two = [{ name: 'Diamond', amount: 126 }, { name: 'Gold ingot', amount: 32 }];
        expect(describePlanTotal(totalOf(two, true), CONVERSIONS)).toEqual({ total: '14 Diamond block + 32 Gold ingot', detail: '≈ 18 Diamond block in total', title: undefined });
        expect(describePlanTotal(totalOf(two, false), CONVERSIONS).detail).toBe('18 Diamond block in total');
    });

    test('more currencies are summed up in the reference currency, the list in the tooltip', () => {
        const three = [{ name: 'Diamond', amount: 9 }, { name: 'Emerald', amount: 3 }, { name: 'Bb coin', amount: 2 }];
        expect(describePlanTotal(totalOf(three, true), CONVERSIONS)).toEqual({ total: '≈ 18 Diamond block', detail: 'in 3 currencies', title: '1 Diamond block + 3 Emerald + 2 Bb coin' });
    });
});

describe('summarizeNeed, describeShortfall and describeSkipped', () => {
    const carrots = trade(item(64, 'GOLDEN_CARROT'), [item(1, 'EMERALD')], 100);
    const more = trade(item(32, 'GOLDEN_CARROT'), [item(1, 'EMERALD')], 200);

    test('the footer counts what the plan gets and the shops', () => {
        expect(summarizeNeed({ lines: [line(carrots, 1, 64), line(more, 2, 32)], received: 128, unitSize: 1 }, 'Golden carrot')).toBe('128 Golden carrot · 2 shops');
        expect(summarizeNeed({ lines: [line(carrots, 1, 9)], received: 18, unitSize: 9 }, 'Diamond block')).toBe('2 Diamond block · 1 shop');
        expect(summarizeNeed({ lines: [], received: 0, unitSize: 1 }, 'Elytra')).toBeUndefined();
    });

    test('warns of a shortfall only when some is for sale', () => {
        expect(describeShortfall({ lines: [line(carrots, 1, 3)], received: 3, shortfall: 2, unitSize: 1 })).toBe('Only 3 for sale right now');
        expect(describeShortfall({ lines: [line(carrots, 1, 3)], received: 3, shortfall: 0, unitSize: 1 })).toBeUndefined();
        expect(describeShortfall({ lines: [], received: 0, shortfall: 5, unitSize: 1 })).toBeUndefined();
    });

    test('counts the offers left out, the reasons in the tooltip', () => {
        expect(describeSkipped({ chestFull: 1, unpriced: 1, paidInGoods: 3 }))
            .toEqual({ text: '5 offers skipped', title: 'Skipped: 3 paid in goods, not currency, 1 full chest, 1 without an exchange rate' });
        expect(describeSkipped({ chestFull: 2, unpriced: 0, paidInGoods: 0 })).toEqual({ text: '2 offers skipped', title: 'Skipped: 2 full chests' });
        expect(describeSkipped({ chestFull: 0, unpriced: 1, paidInGoods: 0 })?.text).toBe('1 offer skipped');
        expect(describeSkipped({ chestFull: 0, unpriced: 0, paidInGoods: 0 })).toBeUndefined();
    });
});

describe('describeAnnouncement', () => {
    const converter: CurrencyConverter = { blockConversions: CONVERSIONS, reference: 'Emerald', convert: (name, amount) => (name === 'Emerald' ? { value: amount, estimated: false } : undefined) };

    test('reads the summary, the total and a shortfall', () => {
        const trades = [trade(item(64, 'GOLDEN_CARROT'), [item(1, 'EMERALD_BLOCK')], 100), trade(item(16, 'GOLDEN_CARROT'), [item(3, 'EMERALD')], 200)];
        const plan = planBulkPurchase([{ item: 'Golden carrot', amount: 300 }], trades.map(sold => ({ ...sold, stock: 2 })), converter);
        expect(describeAnnouncement(plan, 'Golden carrot', CONVERSIONS)).toBe('160 Golden carrot from 2 shops: 2 Emerald block + 6 Emerald. Only 160 for sale right now');
        expect(describeAnnouncement(planBulkPurchase([{ item: 'Golden carrot', amount: 1 }], [], converter), 'Golden carrot', CONVERSIONS)).toBe('Nothing for sale');
    });
});
