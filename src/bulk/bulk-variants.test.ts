import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Item, Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { findBulkVariants } from './bulk-variants.js';

const CONVERSIONS: Readonly<BlockConversions> = { 'diamond block': { base: 'diamond', multiplier: 9 } };

let shops = 0;

const stack = (type: string, extra: Partial<Item> = {}): Item => ({ type, name: '', amount: 1, ...extra });

/**
 * A result of a trade
 * @param resultItem - What it sells
 * @param item1 - What it takes
 * @param item2 - A second cost item
 * @returns The result
 */
function result(resultItem: Item, item1: Item = stack('EMERALD'), item2?: Item): { readonly trade: Trade } {
    shops++;
    return {
        trade: processTrade(
            { resultItem, item1, stock: 5, ...(item2 && { item2 }) },
            { location: `${String(shops * 10)}.0, 64.0, 0.0`, shopOwner: `Owner ${String(shops)}`, world: 'World', recipes: [] },
            []
        ),
    };
}

const MENDING = stack('ELYTRA', { enchant: { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 } });

describe('findBulkVariants', () => {
    test('tells the sold items apart, the plain item named in full first', () => {
        const results = [result(MENDING), result(MENDING), result(MENDING), result(stack('ELYTRA')), result(stack('ELYTRA'))];
        const variants = findBulkVariants(results, 'buy', 'elytra', CONVERSIONS);
        expect(variants.map(variant => [variant.title.name, variant.title.enchantments, variant.offers])).toEqual([
            ['Elytra', undefined, 2],
            ['Elytra', 'Mending · Unb III', 3],
        ]);
        expect(variants[0]?.item).toEqual({ name: 'Elytra', type: 'ELYTRA' });
        expect(variants[1]?.item.stack).toBeDefined();
        expect(variants[1]?.title.enchantmentsTitle).toBe('Enchantments: Mending, Unbreaking III');
    });

    test('without an item named in full, the one most results show comes first', () => {
        const results = [result(stack('IRON_SWORD')), result(stack('DIAMOND_SWORD')), result(stack('DIAMOND_SWORD'))];
        expect(findBulkVariants(results, 'buy', 'sword', CONVERSIONS).map(variant => [variant.title.name, variant.offers])).toEqual([['Diamond sword', 2], ['Iron sword', 1]]);
    });

    test('counts a plain item\'s blocks and shulker boxes as the item, named as typed', () => {
        const box = stack('SHULKER_BOX', { lore: ['- 64x DIAMOND'] });
        const results = [result(stack('DIAMOND_BLOCK')), result(stack('DIAMOND_BLOCK')), result(stack('DIAMOND_BLOCK')), result(stack('DIAMOND')), result(box)];
        expect(findBulkVariants(results, 'buy', 'diamond', CONVERSIONS).map(variant => [variant.item.name, variant.offers])).toEqual([['Diamond', 5]]);
        expect(findBulkVariants(results, 'buy', '"diamond block"', CONVERSIONS).map(variant => [variant.item.name, variant.offers])).toEqual([['Diamond block', 5]]);
        // Without a name typed in full, the name most of them have
        expect(findBulkVariants(results, 'buy', 'dia', CONVERSIONS).map(variant => variant.item)).toEqual([{ name: 'Diamond block', type: 'DIAMOND_BLOCK' }]);
    });

    test('leaves out what cannot be named exactly', () => {
        const mixed = stack('SHULKER_BOX', { lore: ['- 64x DIAMOND', '- 64x SAND'] });
        expect(findBulkVariants([result(mixed), result(stack('POTION'))], 'buy', 'diamond', CONVERSIONS)).toEqual([]);
    });

    test('a named item is only itself', () => {
        const vote = stack('DIAMOND', { name: 'Vote Diamond' });
        const variants = findBulkVariants([result(vote), result(stack('DIAMOND'))], 'buy', 'diamond', CONVERSIONS);
        expect(variants.map(variant => [variant.title.name, variant.item.stack === undefined])).toEqual([['Diamond', true], ['Vote diamond', false]]);
    });

    test('for Paying, the cost items the query names', () => {
        const results = [
            result(stack('ELYTRA'), stack('DIAMOND', { amount: 20 }), stack('EMERALD', { amount: 5 })),
            result(stack('BEACON'), stack('DIAMOND_BLOCK', { amount: 2 })),
        ];
        expect(findBulkVariants(results, 'pay', 'diamond', CONVERSIONS).map(variant => [variant.title.name, variant.offers])).toEqual([['Diamond', 2]]);
        // A quoted name only matches that name
        expect(findBulkVariants(results.slice(0, 1), 'pay', '"emerald"', CONVERSIONS).map(variant => variant.title.name)).toEqual(['Emerald']);
    });

    test('for Paying, both cost items when neither matches alone', () => {
        const results = [result(stack('ELYTRA'), stack('ENCHANTED_BOOK', { enchant: { 'minecraft:mending': 1 } }), stack('DIAMOND', { amount: 3 }))];
        expect(findBulkVariants(results, 'pay', 'mending book', CONVERSIONS).map(variant => variant.title.name)).toHaveLength(2);
    });
});
