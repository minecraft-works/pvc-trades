import { beforeAll, describe, expect, test } from 'vitest';

import { blockConversionsStore } from '../stores/index.js';
import { getBulkItem, toItemCount, toItemKey } from './bulk-item.js';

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
    test('names a plain, a renamed and an enchanted item exactly', () => {
        expect(getBulkItem({ resultItem: { type: 'DIAMOND', name: '', amount: 64 } })).toEqual({ name: 'Diamond', type: 'DIAMOND' });
        expect(getBulkItem({ resultItem: { type: 'DIAMOND', name: 'Vote Diamond', amount: 1 } })).toEqual({ name: 'Vote diamond', type: 'DIAMOND' });
        expect(getBulkItem({ resultItem: { type: 'DIAMOND_PICKAXE', name: '', amount: 1, enchant: { efficiency: 5 } } }))
            .toEqual({ name: 'Diamond pickaxe [efficiency 5]', type: 'DIAMOND_PICKAXE' });
    });

    test('a shulker box of one item sells that item; a mixed one or an unnamed potion cannot be named', () => {
        expect(getBulkItem({ resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x DIAMOND_BLOCK'] } }))
            .toEqual({ name: 'Diamond block', type: 'DIAMOND_BLOCK' });
        expect(getBulkItem({ resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x SAND', '- 64x GRAVEL'] } })).toBeUndefined();
        expect(getBulkItem({ resultItem: { type: 'POTION', name: '', amount: 1 } })).toBeUndefined();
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
