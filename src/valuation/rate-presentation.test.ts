import { describe, expect, test } from 'vitest';

import type { BlockConversions } from './block-conversions.js';
import { formatInDiamonds, formatMultiplier, getBlockOf, presentAmount } from './rate-presentation.js';

const CONVERSIONS: Readonly<BlockConversions> = {
    'diamond block': { base: 'diamond', multiplier: 9 },
    'emerald block': { base: 'emerald', multiplier: 9 },
    'quartz block': { base: 'nether quartz', multiplier: 4, reversible: false },
};

describe('rate presentation', () => {
    test('shows large amounts and whole numbers of blocks in blocks', () => {
        expect(presentAmount(144, 'Emerald', CONVERSIONS)).toEqual({ amount: 16, unit: 'Emerald block' });
        expect(presentAmount(18, 'Diamond', CONVERSIONS)).toEqual({ amount: 2, unit: 'Diamond block' });
        expect(presentAmount(13, 'Emerald', CONVERSIONS)).toEqual({ amount: 13, unit: 'Emerald' });
    });

    test('finds the block that crafts back into a currency', () => {
        expect(getBlockOf('Diamond', CONVERSIONS)).toEqual({ name: 'Diamond block', multiplier: 9 });
        expect(getBlockOf('Nether quartz', CONVERSIONS)).toBeUndefined();
    });
});

describe('chain gains', () => {
    test('counts emeralds in diamonds, or in emeralds when diamonds have no value', () => {
        expect(formatInDiamonds(6885, 180)).toBe('≈ 38 Diamond');
        expect(formatInDiamonds(64, 180)).toBe('≈ 0.36 Diamond');
        expect(formatInDiamonds(6885, undefined)).toBe('6,885 Emerald');
    });

    test('shows a multiplier with two significant digits below 10 and whole numbers from 10', () => {
        expect([formatMultiplier(74, 64), formatMultiplier(310, 64), formatMultiplier(6949, 64), formatMultiplier(58, 64)])
            .toEqual(['×1.2', '×4.8', '×109', '×0.91']);
    });
});