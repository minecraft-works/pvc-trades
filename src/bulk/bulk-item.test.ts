import { beforeAll, describe, expect, test } from 'vitest';

import { blockConversionsStore } from '../stores/index.js';
import { getBulkItem, getSoldStack, toItemCount, toItemKey, toPlainKey } from './bulk-item.js';

beforeAll(() => {
    blockConversionsStore.set({ 'diamond block': { base: 'diamond', multiplier: 9 } });
});

describe('toItemKey', () => {
    test('names an item the same by display name and by Minecraft id', () => {
        expect(toItemKey('minecraft:oak_log')).toBe('oak log');
        expect(toItemKey('OAK_LOG')).toBe('oak log');
        expect(toItemKey('  Oak   log ')).toBe('oak log');
        expect(toItemKey('Diamond pickaxe [efficiency 5]')).toBe('diamond pickaxe [efficiency 5]');
    });
});

describe('getBulkItem', () => {
    test('names a plain item by type, and a renamed or enchanted one by its exact stack', () => {
        expect(getBulkItem({ resultItem: { type: 'DIAMOND', name: '', amount: 64 } })).toEqual({ name: 'Diamond', type: 'DIAMOND' });
        expect(getBulkItem({ resultItem: { type: 'DIAMOND', name: 'Vote Diamond', amount: 1 } }))
            .toEqual({ name: 'Vote diamond', type: 'DIAMOND', stack: expect.stringContaining('Vote Diamond') as unknown });
        expect(getBulkItem({ resultItem: { type: 'DIAMOND_PICKAXE', name: '', amount: 1, enchant: { efficiency: 5 } } }))
            .toMatchObject({ name: 'Diamond pickaxe [efficiency 5]', type: 'DIAMOND_PICKAXE' });
    });

    test('a shulker box of one item sells that item; a mixed one or an unnamed potion cannot be named', () => {
        expect(getBulkItem({ resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x DIAMOND_BLOCK'] } }))
            .toEqual({ name: 'Diamond block', type: 'DIAMOND_BLOCK' });
        expect(getBulkItem({ resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x SAND', '- 64x GRAVEL'] } })).toBeUndefined();
        expect(getBulkItem({ resultItem: { type: 'POTION', name: '', amount: 1 } })).toBeUndefined();
    });
});

describe('getSoldStack', () => {
    test('a plain item, its block and an unnamed shulker box of it are one item in base units', () => {
        const plain = getSoldStack({ type: 'DIAMOND', name: '', amount: 5 });
        expect(plain).toEqual({ key: 'item:diamond', name: 'Diamond', units: 5, stack: undefined });
        expect(getSoldStack({ type: 'minecraft:diamond_block', name: '', amount: 2 })).toMatchObject({ key: 'item:diamond', units: 18 });
        expect(getSoldStack({ type: 'SHULKER_BOX', name: '', amount: 2, lore: ['- 64x DIAMOND'] })).toMatchObject({ key: 'item:diamond', units: 128 });
        // A name that only repeats the contents changes nothing
        expect(getSoldStack({ type: 'SHULKER_BOX', name: 'Diamond', amount: 1, lore: ['- 64x DIAMOND'] })).toMatchObject({ key: 'item:diamond' });
        expect(toPlainKey('minecraft:diamond_block')).toBe('item:diamond');
    });

    test('a name, lore or any enchantment makes a stack only itself', () => {
        const fake = getSoldStack({ type: 'DIRT', name: 'Diamond', amount: 5 });
        expect(fake).toMatchObject({ name: 'Diamond', units: 5 });
        expect(fake?.key).not.toBe('item:diamond');
        expect(fake?.key).toBe(fake?.stack);
        const stacks = [
            fake,
            getSoldStack({ type: 'DIAMOND', name: 'Diamond', amount: 1 }),
            getSoldStack({ type: 'DIAMOND_BLOCK', name: 'Diamond block', amount: 1 }),
            getSoldStack({ type: 'DIAMOND_SWORD', name: '', amount: 1, lore: ['Soulbound'] }),
            getSoldStack({ type: 'DIAMOND', name: '', amount: 1, enchant: { lure: 1 } }),
            getSoldStack({ type: 'SHULKER_BOX', name: 'Vote diamonds', amount: 1, lore: ['- 64x DIAMOND'] }),
        ];
        expect(new Set(stacks.map(stack => stack?.key)).size).toBe(stacks.length);
        expect(stacks.every(stack => stack?.key.startsWith('stack:'))).toBe(true);
        // A custom-named block counts as itself, not as 9 of its base
        expect(stacks[2]?.units).toBe(1);
    });

    test('the same enchantments in another order are the same stack', () => {
        expect(getSoldStack({ type: 'BOW', name: '', amount: 1, enchant: { power: 5, mending: 1 } })?.key)
            .toBe(getSoldStack({ type: 'BOW', name: '', amount: 1, enchant: { mending: 1, power: 5 } })?.key);
    });
});

describe('toItemCount', () => {
    test('counts stacks by the item\'s stack size and a shulker box as 27 stacks', () => {
        expect(toItemCount(5, 'items', 'DIAMOND')).toBe(5);
        expect(toItemCount(2, 'stacks', 'DIAMOND')).toBe(128);
        expect(toItemCount(2, 'stacks', 'ENDER_PEARL')).toBe(32);
        expect(toItemCount(2, 'stacks', 'DIAMOND_SWORD')).toBe(2);
        expect(toItemCount(1, 'shulkers', 'DIAMOND')).toBe(1728);
        expect(toItemCount(1, 'shulkers', 'TOTEM_OF_UNDYING')).toBe(27);
    });

    test('is 0 for anything but a positive whole amount', () => {
        expect(toItemCount(0, 'items', 'DIAMOND')).toBe(0);
        expect(toItemCount(-3, 'stacks', 'DIAMOND')).toBe(0);
        expect(toItemCount(1.5, 'stacks', 'DIAMOND')).toBe(0);
        expect(toItemCount(Number.NaN, 'items', 'DIAMOND')).toBe(0);
    });
});
