/**
 * Unit tests for src/identical-trades.ts
 */
import { describe, expect, test } from 'vitest';

import { isFullyDescribed, mergeIdenticalRecipes } from './identical-trades.js';
import type { Item, Recipe } from './types.js';

const DIAMOND_BLOCKS: Item = { type: 'DIAMOND_BLOCK', name: '', amount: 7 };
const ELYTRA: Item = { type: 'ELYTRA', name: '', amount: 1, enchant: { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 } };

/**
 * A trade of the Elytra for 7 diamond blocks, with changes
 * @param stock - Stock
 * @param changes - Fields to replace
 * @returns Recipe
 */
const elytra = (stock: number, changes: Partial<Recipe> = {}): Recipe => ({ resultItem: ELYTRA, item1: DIAMOND_BLOCKS, stock, ...changes });

describe('mergeIdenticalRecipes', () => {
    test('merges identical trades into the one with the highest stock, never the sum', () => {
        const recipes = [elytra(1), elytra(2), elytra(2)];

        expect(mergeIdenticalRecipes(recipes)).toEqual([elytra(2)]);
        expect(mergeIdenticalRecipes(recipes)[0]).toBe(recipes[1]);
    });

    test('keeps the merged trade at the place of the first listing and the rest in feed order', () => {
        const diamond = elytra(5, { resultItem: { type: 'DIAMOND', name: '', amount: 1 } });
        const emerald = elytra(3, { resultItem: { type: 'EMERALD', name: '', amount: 1 } });
        const recipes = [diamond, elytra(0), emerald, elytra(4), diamond];

        expect(mergeIdenticalRecipes(recipes)).toEqual([diamond, elytra(4), emerald]);
    });

    test('returns the same array when nothing is listed twice', () => {
        const recipes = [elytra(1), elytra(1, { item1: { ...DIAMOND_BLOCKS, amount: 8 } })];

        expect(mergeIdenticalRecipes(recipes)).toBe(recipes);
    });

    test('treats the same enchantments in another order as identical', () => {
        const reordered = elytra(3, { resultItem: { ...ELYTRA, enchant: { 'minecraft:unbreaking': 3, 'minecraft:mending': 1 } } });

        expect(mergeIdenticalRecipes([elytra(1), reordered])).toEqual([reordered]);
    });

    test.each([
        ['enchantments', { resultItem: { ...ELYTRA, enchant: { 'minecraft:mending': 1 } } }],
        ['name', { resultItem: { ...ELYTRA, name: 'Wings' } }],
        ['lore', { resultItem: { ...ELYTRA, lore: ['Signed'] } }],
        ['amount', { resultItem: { ...ELYTRA, amount: 2 } }],
        ['cost', { item1: { ...DIAMOND_BLOCKS, amount: 8 } }],
        ['second cost item', { item2: { type: 'EMERALD', name: '', amount: 1 } }],
    ])('keeps trades with a different %s apart', (_difference, changes: Partial<Recipe>) => {
        expect(mergeIdenticalRecipes([elytra(1), elytra(1, changes)])).toHaveLength(2);
    });

    test.each([
        ['an enchanted book without enchantments', { resultItem: { type: 'ENCHANTED_BOOK', name: '', amount: 1 } }],
        ['a potion', { resultItem: { type: 'POTION', name: '', amount: 1 } }],
        ['map art', { resultItem: { type: 'FILLED_MAP', name: 'yuji', amount: 1 } }],
        ['a written book as payment', { item1: { type: 'WRITTEN_BOOK', name: '', amount: 1 } }],
        ['a shulker box of fish buckets', { resultItem: { type: 'LIME_SHULKER_BOX', name: '', amount: 1, lore: ['- 1x TROPICAL_FISH_BUCKET'] } }],
    ])('keeps listings of %s apart: the feed cannot tell them apart', (_item, changes: Partial<Recipe>) => {
        expect(mergeIdenticalRecipes([elytra(1, changes), elytra(2, changes)])).toHaveLength(2);
    });
});

describe('isFullyDescribed', () => {
    test.each([
        'POTION', 'SPLASH_POTION', 'LINGERING_POTION', 'TIPPED_ARROW', 'GOAT_HORN', 'AXOLOTL_BUCKET', 'TROPICAL_FISH_BUCKET',
        'WRITTEN_BOOK', 'FILLED_MAP', 'OMINOUS_BOTTLE', 'SUSPICIOUS_STEW', 'FIREWORK_ROCKET', 'DECORATED_POT', 'PLAYER_HEAD',
        'WOLF_ARMOR', 'LEATHER_CHESTPLATE', 'WHITE_BANNER', 'BUNDLE', 'RED_BUNDLE', 'ENCHANTED_BOOK', 'minecraft:potion',
    ])('%s is not', (type) => {
        expect(isFullyDescribed({ type, name: '', amount: 1 })).toBe(false);
    });

    test.each([
        ['an enchanted book with its enchantments', { type: 'ENCHANTED_BOOK', enchant: { 'minecraft:mending': 1 } }],
        ['leather', { type: 'LEATHER' }],
        ['a banner pattern', { type: 'FLOW_BANNER_PATTERN' }],
        ['an empty shulker box', { type: 'SHULKER_BOX' }],
        ['a shulker box of quartz', { type: 'SHULKER_BOX', lore: ['- 64x QUARTZ_BLOCK', '- 64x QUARTZ_BLOCK'] }],
    ])('%s is', (_item, item) => {
        expect(isFullyDescribed({ name: '', amount: 1, ...item })).toBe(true);
    });

    test.each([
        ['potions', '- 1x POTION'],
        ['a named stack, whose type is unknown', '- 1x Terminal 1_0'],
        ['enchanted books, whose enchantments are not listed', '- 1x ENCHANTED_BOOK'],
    ])('a shulker box of %s is not', (_contents, line) => {
        expect(isFullyDescribed({ type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x QUARTZ_BLOCK', line] })).toBe(false);
    });
});
