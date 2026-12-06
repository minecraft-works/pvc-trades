/**
 * Unit tests for search/enchant-match.ts
 */

import { describe, expect, test } from 'vitest';

import { describeEnchantments } from '../enchantments.js';
import { createEnchantmentMatcher } from './enchant-match.js';

const BOOTS = describeEnchantments([{
    type: 'DIAMOND_BOOTS',
    name: '',
    amount: 1,
    enchant: { feather_falling: 4, fire_protection: 4, mending: 1, protection: 3, unbreaking: 3 },
}]);

const find = (query: string): readonly string[] => createEnchantmentMatcher(query)(BOOTS);

describe('createEnchantmentMatcher', () => {
    test('finds an enchantment by (part of) its name', () => {
        expect(find('mending')).toEqual(['mending']);
        expect(find('unb')).toEqual(['unbreaking']);
        expect(find('protection')).toEqual(['fire_protection', 'protection']);
    });

    test('finds a level in digits or Roman numerals', () => {
        expect(find('unbreaking 3')).toEqual(['unbreaking']);
        expect(find('unbreaking iii')).toEqual(['unbreaking']);
        expect(find('unbreaking 2')).toEqual([]);
    });

    test('a query naming one enchantment does not mark others sharing a word', () => {
        expect(find('fire protection 4')).toEqual(['fire_protection']);
    });

    test('finds each enchantment named in a longer query, with its level', () => {
        expect(find('diamond boots mending')).toEqual(['mending']);
        expect(find('mending unbreaking 3')).toEqual(['mending', 'unbreaking']);
        // "3" belongs to unbreaking, so Protection III is not marked for it
        expect(find('boots unbreaking 3')).toEqual(['unbreaking']);
    });

    test('finds nothing without enchantments or a query', () => {
        expect(find('diamond boots')).toEqual([]);
        expect(find('  ')).toEqual([]);
        expect(createEnchantmentMatcher('mending')([])).toEqual([]);
    });
});
