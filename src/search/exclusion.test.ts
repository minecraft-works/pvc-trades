/**
 * Unit tests for search/exclusion.ts
 */

import { describe, expect, test } from 'vitest';

import { splitExclusions } from './exclusion.js';

describe('splitExclusions', () => {
    test.each([
        ['sword -netherite', 'sword', ['netherite']],
        ['-netherite sword', 'sword', ['netherite']],
        ['-"map art"', '', ['"map art"']],
        ['banner -"map art" -wool', 'banner', ['"map art"', 'wool']],
        ['"diamond" -block', '"diamond"', ['block']],
        ['diamond  pickaxe', 'diamond pickaxe', []],
    ])('%j finds %j and leaves out %j', (query, include, exclude) => {
        expect(splitExclusions(query)).toEqual({ include, exclude });
    });

    test('a "-" inside a word is part of the word', () => {
        expect(splitExclusions('x-ray')).toEqual({ include: 'x-ray', exclude: [] });
    });

    test('a lone "-" or empty quotes, still being typed, are ignored', () => {
        expect(splitExclusions('sword -')).toEqual({ include: 'sword', exclude: [] });
        expect(splitExclusions('-')).toEqual({ include: '', exclude: [] });
        expect(splitExclusions('-"')).toEqual({ include: '', exclude: [] });
        expect(splitExclusions('-""')).toEqual({ include: '', exclude: [] });
        expect(splitExclusions('--')).toEqual({ include: '', exclude: [] });
    });

    test('an unclosed quoted exclusion matches as plain words until it is closed', () => {
        expect(splitExclusions('-"map ar')).toEqual({ include: '', exclude: ['map ar'] });
    });
});
