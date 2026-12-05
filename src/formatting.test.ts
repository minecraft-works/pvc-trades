/**
 * Unit tests for src/formatting.ts
 */
import { describe, expect, test } from 'vitest';

import { currencyDisplayName, formatAmount, formatName, formatQuantity } from './formatting.js';

// String constants to avoid duplication
const DIAMOND = 'DIAMOND';
const VOTE_DIAMOND_TYPE = 'Vote Diamond';

describe('formatName', () => {
    test('uses item name if present', () => {
        expect(formatName({ type: DIAMOND, name: VOTE_DIAMOND_TYPE, amount: 1 })).toBe('Vote diamond');
    });

    test('uses type if no name', () => {
        expect(formatName({ type: 'DIAMOND_BLOCK', name: '', amount: 1 })).toBe('Diamond block');
    });

    test('replaces underscores with spaces', () => {
        expect(formatName({ type: 'EMERALD_BLOCK', name: '', amount: 1 })).toBe('Emerald block');
    });

    test('handles empty name and type', () => {
        expect(formatName({ type: '', name: '', amount: 1 })).toBe('');
    });
});

describe('formatQuantity', () => {
    test('puts the amount before the name with a multiplication sign', () => {
        expect(formatQuantity(64, 'Emerald')).toBe('64× Emerald');
        expect(formatQuantity(1, 'Shulker box')).toBe('1× Shulker box');
    });
});

describe('formatAmount', () => {
    test('rounds to what matters', () => {
        expect(formatAmount(17.2)).toBe('17');
        expect(formatAmount(5.22)).toBe('5.2');
        expect(formatAmount(7.95)).toBe('8');
        expect(formatAmount(1728)).toBe('1,728');
        expect(formatAmount(undefined)).toBe('\u2014');
    });
});

describe('currencyDisplayName', () => {
    test('drops the enchantment signature and capitalises', () => {
        expect(currencyDisplayName('bb coin [loyalty 10]')).toBe('Bb coin');
        expect(currencyDisplayName('emerald')).toBe('Emerald');
    });
});
