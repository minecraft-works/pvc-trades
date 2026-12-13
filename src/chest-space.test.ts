import { describe, expect, test } from 'vitest';

import { getMaxStackSize, getMinimumSlots, isChestFull } from './chest-space.js';
import { ADMIN_SHOP_OWNER } from './constants/game.js';
import type { Item, Recipe } from './types.js';

const item = (type: string, amount: number, extra: Partial<Item> = {}): Item => ({ type, name: '', amount, ...extra });
const recipe = (result: Item, stock: number, pay = item('EMERALD', 1)): Recipe => ({ resultItem: result, item1: pay, stock });

describe('getMaxStackSize', () => {
    test.each([
        ['DIAMOND_PICKAXE', 1], ['ELYTRA', 1], ['RED_SHULKER_BOX', 1], ['WATER_BUCKET', 1], ['MUSIC_DISC_CAT', 1], ['ENCHANTED_BOOK', 1], ['OAK_BOAT', 1],
        ['ENDER_PEARL', 16], ['BUCKET', 16], ['OAK_SIGN', 16], ['WHITE_BANNER', 16],
        ['DIAMOND', 64], ['EMERALD_BLOCK', 64], ['FIREWORK_STAR', 64], ['SWEET_BERRIES', 64],
    ])('%s stacks to %i', (type, size) => {
        expect(getMaxStackSize(type)).toBe(size);
    });
});

describe('getMinimumSlots', () => {
    test('counts the stacks of everything a two-way exchange holds', () => {
        // 1582 diamonds (25 slots) and 184 × 10 emerald blocks (29 slots)
        const exchange = { recipes: [
            recipe(item('DIAMOND', 1), 1582, item('EMERALD_BLOCK', 11)),
            recipe(item('EMERALD_BLOCK', 10), 184, item('DIAMOND', 1)),
        ] };
        expect(getMinimumSlots(exchange)).toBe(54);
    });

    test('counts an item sold in several trades once, at its largest pile', () => {
        // 828 × 4 = 3312 honey blocks: 52 slots, not four times that
        const honey = { recipes: [4, 8, 16, 32].map(amount => recipe(item('HONEY_BLOCK', amount), Math.floor(3312 / amount))) };
        expect(getMinimumSlots(honey)).toBe(52);
    });

    test('keeps items with another name, enchantment or lore in stacks of their own', () => {
        const books = { recipes: [
            recipe(item('PAPER', 10), 1),
            recipe(item('PAPER', 10, { name: 'Ticket' }), 1),
            recipe(item('PAPER', 10, { lore: ['Signed'] }), 1),
        ] };
        expect(getMinimumSlots(books)).toBe(3);
    });
});

describe('isChestFull', () => {
    test('is true when what a shop sells fills a double chest', () => {
        expect(isChestFull({ shopOwner: 'Paltix', recipes: [recipe(item('SHULKER_BOX', 1), 54)] })).toBe(true);
        expect(isChestFull({ shopOwner: 'Paltix', recipes: [recipe(item('SHULKER_BOX', 1), 53)] })).toBe(false);
        expect(isChestFull({ shopOwner: 'Abreux', recipes: [recipe(item('SWEET_BERRIES', 64), 54)] })).toBe(true);
    });

    test('is never true for admin shops, whose stock is a placeholder', () => {
        expect(isChestFull({ shopOwner: ADMIN_SHOP_OWNER, recipes: [recipe(item('COBBLESTONE', 1), 93_313)] })).toBe(false);
    });
});
