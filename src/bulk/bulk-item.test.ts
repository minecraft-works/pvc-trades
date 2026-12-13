import { describe, expect, test } from 'vitest';

import type { BlockConversions } from '../valuation/block-conversions.js';
import { getAmountUnits, getBulkItem, getSoldStack, MAX_BULK_AMOUNT, parseBulkAmount, stepBulkAmount, toItemCount, toItemKey, toPlainKey } from './bulk-item.js';

const CONVERSIONS: Readonly<BlockConversions> = { 'diamond block': { base: 'diamond', multiplier: 9 } };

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
        expect(getBulkItem({ resultItem: { type: 'DIAMOND', name: '', amount: 64 } }, CONVERSIONS)).toEqual({ name: 'Diamond', type: 'DIAMOND' });
        expect(getBulkItem({ resultItem: { type: 'DIAMOND', name: 'Vote Diamond', amount: 1 } }, CONVERSIONS))
            .toEqual({ name: 'Vote diamond', type: 'DIAMOND', stack: expect.stringContaining('Vote Diamond') as unknown });
        expect(getBulkItem({ resultItem: { type: 'DIAMOND_PICKAXE', name: '', amount: 1, enchant: { efficiency: 5 } } }, CONVERSIONS))
            .toMatchObject({ name: 'Diamond pickaxe [efficiency 5]', type: 'DIAMOND_PICKAXE' });
    });

    test('a shulker box of one item sells that item; a mixed one or an unnamed potion cannot be named', () => {
        expect(getBulkItem({ resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x DIAMOND_BLOCK'] } }, CONVERSIONS))
            .toEqual({ name: 'Diamond block', type: 'DIAMOND_BLOCK' });
        expect(getBulkItem({ resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x SAND', '- 64x GRAVEL'] } }, CONVERSIONS)).toBeUndefined();
        expect(getBulkItem({ resultItem: { type: 'POTION', name: '', amount: 1 } }, CONVERSIONS)).toBeUndefined();
    });
});

/**
 * The key of an Inactivity Ticket stack
 * @param name - Its name
 * @param line - Its lore
 * @returns The sold stack's key
 */
function ticketKey(name: string, line: string): string | undefined {
    return getSoldStack({ name, type: 'PAPER', amount: 64, lore: [line], enchant: { 'minecraft:efficiency': 1 } }, CONVERSIONS)?.key;
}

describe('getSoldStack', () => {
    test('a plain item, its block and an unnamed shulker box of it are one item in base units', () => {
        const plain = getSoldStack({ type: 'DIAMOND', name: '', amount: 5 }, CONVERSIONS);
        expect(plain).toEqual({ key: 'item:diamond', name: 'Diamond', units: 5, stack: undefined });
        expect(getSoldStack({ type: 'minecraft:diamond_block', name: '', amount: 2 }, CONVERSIONS)).toMatchObject({ key: 'item:diamond', units: 18 });
        expect(getSoldStack({ type: 'SHULKER_BOX', name: '', amount: 2, lore: ['- 64x DIAMOND'] }, CONVERSIONS)).toMatchObject({ key: 'item:diamond', units: 128 });
        // A name that only repeats the contents changes nothing
        expect(getSoldStack({ type: 'SHULKER_BOX', name: 'Diamond', amount: 1, lore: ['- 64x DIAMOND'] }, CONVERSIONS)).toMatchObject({ key: 'item:diamond' });
        expect(toPlainKey('minecraft:diamond_block', CONVERSIONS)).toBe('item:diamond');
    });

    test('a name, lore or any enchantment makes a stack only itself', () => {
        const fake = getSoldStack({ type: 'DIRT', name: 'Diamond', amount: 5 }, CONVERSIONS);
        expect(fake).toMatchObject({ name: 'Dirt “Diamond”', units: 5 });
        expect(fake?.key).not.toBe('item:diamond');
        expect(fake?.key).toBe(fake?.stack);
        const stacks = [
            fake,
            getSoldStack({ type: 'DIAMOND', name: 'Diamond', amount: 1 }, CONVERSIONS),
            getSoldStack({ type: 'DIAMOND_BLOCK', name: 'Diamond block', amount: 1 }, CONVERSIONS),
            getSoldStack({ type: 'DIAMOND_SWORD', name: '', amount: 1, lore: ['Soulbound'] }, CONVERSIONS),
            getSoldStack({ type: 'DIAMOND', name: '', amount: 1, enchant: { lure: 1 } }, CONVERSIONS),
            getSoldStack({ type: 'SHULKER_BOX', name: 'Vote diamonds', amount: 1, lore: ['- 64x DIAMOND'] }, CONVERSIONS),
        ];
        expect(new Set(stacks.map(stack => stack?.key)).size).toBe(stacks.length);
        expect(stacks.every(stack => stack?.key.startsWith('stack:'))).toBe(true);
        // A custom-named block counts as itself, not as 9 of its base
        expect(stacks[2]?.units).toBe(1);
    });

    test('the same enchantments in another order are the same stack', () => {
        expect(getSoldStack({ type: 'BOW', name: '', amount: 1, enchant: { power: 5, mending: 1 } }, CONVERSIONS)?.key)
            .toBe(getSoldStack({ type: 'BOW', name: '', amount: 1, enchant: { mending: 1, power: 5 } }, CONVERSIONS)?.key);
    });

    test('colour codes in the name or lore leave the stack the same: the mapper drops them, the shops keep them', () => {
        expect(ticketKey('§bInactivity Ticket', 'every §6§o30 Minutes §5§oof AFK time.')).toBe(ticketKey('Inactivity Ticket', 'every 30 Minutes of AFK time.'));
        expect(ticketKey('Inactivity Ticket', 'every 30 Minutes of AFK time.')).not.toBe(ticketKey('Inactivity Ticket', 'every 4 Hours of AFK time.'));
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

describe('getAmountUnits', () => {
    test('offers stacks only for an item that stacks, and sizes a shulker box by the stack', () => {
        expect(getAmountUnits('DIAMOND').map(({ unit, items }) => [unit, items])).toEqual([['items', 1], ['stacks', 64], ['shulkers', 1728]]);
        expect(getAmountUnits('ENDER_PEARL').map(({ unit, items }) => [unit, items])).toEqual([['items', 1], ['stacks', 16], ['shulkers', 432]]);
        expect(getAmountUnits('ELYTRA').map(({ unit, items }) => [unit, items])).toEqual([['items', 1], ['shulkers', 27]]);
    });
});

describe('parseBulkAmount and stepBulkAmount', () => {
    test('read a whole amount up to the maximum, and nothing else', () => {
        expect(parseBulkAmount(' 12 ')).toBe(12);
        expect(parseBulkAmount('123456')).toBe(MAX_BULK_AMOUNT);
        expect(parseBulkAmount('')).toBe(0);
        expect(parseBulkAmount('1.5')).toBe(0);
        expect(parseBulkAmount('-2')).toBe(0);
    });

    test('step within 1 and the maximum, from 0 when the field is empty', () => {
        expect(stepBulkAmount('2', 1)).toBe(3);
        expect(stepBulkAmount('2', -1)).toBe(1);
        expect(stepBulkAmount('1', -1)).toBe(1);
        expect(stepBulkAmount('', 1)).toBe(1);
        expect(stepBulkAmount(String(MAX_BULK_AMOUNT), 1)).toBe(MAX_BULK_AMOUNT);
    });
});
