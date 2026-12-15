/**
 * Unit tests for src/valuation/item-names.ts
 */
import { describe, expect, test } from 'vitest';

import { describeItemStack, getItemName, getItemStackNames, parseShulkerContents } from './item-names.js';

const COOKED_BEEF_TITLE = 'Cooked beef';
const LORE_GUNPOWDER = '- 64x GUNPOWDER';
const DIAMOND_TITLE = 'Diamond';

describe('parseShulkerContents', () => {
    test('parses single item type', () => {
        const lore = [LORE_GUNPOWDER, LORE_GUNPOWDER, LORE_GUNPOWDER];
        const result = parseShulkerContents(lore);
        expect(result.defaultName).toBe('Gunpowder');
        expect(result.defaultTotal).toBe(192);
    });

    test('parses mixed items and returns most common', () => {
        const lore = ['- 64x COOKED_COD', '- 10x COOKED_BEEF'];
        const result = parseShulkerContents(lore);
        expect(result.defaultName).toBe('Cooked cod');
        expect(result.defaultTotal).toBe(64);
    });

    test('includes minority items for search', () => {
        const lore = ['- 64x COOKED_COD', '- 10x COOKED_BEEF'];
        const result = parseShulkerContents(lore);
        const beef = result.items.find(index => index.key === 'cooked_beef');
        expect(beef?.name).toBe(COOKED_BEEF_TITLE);
        expect(beef?.total).toBe(10);
    });

    test('handles empty lore', () => {
        const result = parseShulkerContents([]);
        expect(result.defaultName).toBe('Shulker box');
        expect(result.items.length).toBe(0);
    });

    test('sums up multiple stacks', () => {
        const lore = ['- 64x DIAMOND', '- 64x DIAMOND', '- 32x DIAMOND'];
        const result = parseShulkerContents(lore);
        expect(result.defaultTotal).toBe(160);
    });
});

describe('renamed items', () => {
    const fakeDiamond = { type: 'DIRT', name: DIAMOND_TITLE, amount: 3 };

    test('a dirt named "Diamond" is shown as renamed dirt, never as Diamond', () => {
        expect(describeItemStack(fakeDiamond)).toEqual({ amount: 3, name: 'Dirt “Diamond”' });
        expect(getItemStackNames(fakeDiamond)).toEqual(['Dirt “Diamond”']);
    });

    test('a name that only repeats the item type is the plain item', () => {
        expect(getItemName({ type: 'DIAMOND_BLOCK', name: ' diamond BLOCK ', amount: 1 })).toBe('Diamond block');
    });

    test('filled shulker boxes and bundles keep their labels', () => {
        const box = { type: 'SHULKER_BOX', name: 'mending', amount: 1, lore: ['- 1x ENCHANTED_BOOK'] };
        expect(describeItemStack(box)).toEqual({ amount: 1, name: 'Enchanted book “mending”' });
        expect(getItemStackNames(box)).toEqual(['Mending', 'Enchanted book']);
        expect(describeItemStack({ type: 'BLUE_BUNDLE', name: 'Coca-Cola', amount: 1 }).name).toBe('Blue bundle “Coca-Cola”');
    });
});
