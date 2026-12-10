import { describe, expect, test } from 'vitest';

import { getWorldDisplayName, getWorldId, isNether } from './worlds.js';

const OVERWORLD = 'overworld';

describe('getWorldId', () => {
    test('returns overworld for normal world', () => {
        expect(getWorldId('minecraft:overworld')).toBe(OVERWORLD);
        expect(getWorldId(OVERWORLD)).toBe(OVERWORLD);
        expect(getWorldId('world')).toBe(OVERWORLD);
    });

    test('returns the_nether for nether world', () => {
        expect(getWorldId('minecraft:the_nether')).toBe('the_nether');
        expect(getWorldId('the_nether')).toBe('the_nether');
        expect(getWorldId('nether')).toBe('the_nether');
    });

    test('returns the_end for end world', () => {
        expect(getWorldId('minecraft:the_end')).toBe('the_end');
        expect(getWorldId('the_end')).toBe('the_end');
        expect(getWorldId('end')).toBe('the_end');
    });

    test('returns overworld for World (capitalized)', () => {
        expect(getWorldId('World')).toBe(OVERWORLD);
    });

    test('returns the_nether for World_nether', () => {
        expect(getWorldId('World_nether')).toBe('the_nether');
    });

    test('returns the_end for World_the_end', () => {
        expect(getWorldId('World_the_end')).toBe('the_end');
    });

    test('handles empty string as overworld', () => {
        expect(getWorldId('')).toBe(OVERWORLD);
    });

    test('handles mixed case nether variants', () => {
        expect(getWorldId('THE_NETHER')).toBe('the_nether');
        expect(getWorldId('The_Nether')).toBe('the_nether');
        expect(getWorldId('NETHER')).toBe('the_nether');
    });

    test('handles mixed case end variants', () => {
        expect(getWorldId('THE_END')).toBe('the_end');
        expect(getWorldId('The_End')).toBe('the_end');
        expect(getWorldId('END')).toBe('the_end');
    });
});

describe('isNether', () => {
    test('returns true for "the_nether"', () => {
        expect(isNether('the_nether')).toBe(true);
    });

    test('returns true for "nether"', () => {
        expect(isNether('nether')).toBe(true);
    });

    test('returns true for "World_nether"', () => {
        expect(isNether('World_nether')).toBe(true);
    });

    test('returns true for "THE_NETHER" (case insensitive)', () => {
        expect(isNether('THE_NETHER')).toBe(true);
    });

    test('returns false for "overworld"', () => {
        expect(isNether('overworld')).toBe(false);
    });

    test('returns false for "the_end"', () => {
        expect(isNether('the_end')).toBe(false);
    });

    test('returns false for empty string', () => {
        expect(isNether('')).toBe(false);
    });

    test('returns false for "World"', () => {
        expect(isNether('World')).toBe(false);
    });
});

describe('getWorldDisplayName', () => {
    test('names each world', () => {
        expect(getWorldDisplayName('the_nether')).toBe('Nether');
        expect(getWorldDisplayName('world_the_end')).toBe('The End');
        expect(getWorldDisplayName('overworld')).toBe('Overworld');
    });
});
