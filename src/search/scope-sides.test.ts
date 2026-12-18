import { describe, expect, test } from 'vitest';

import type { Item, Trade } from '../types.js';
import { findLens } from './lenses.js';
import { EMPTY_SCOPE } from './scope.js';
import { biomePart, createLensCountCheck, getScopeLens, lensCountPart } from './scope-sides.js';

const plainItem = (type: string): Item => ({ type, name: '', amount: 1 });
const plainTrade = (result: string): Trade => ({ resultItem: plainItem(result), item1: plainItem('EMERALD') }) as Trade;

describe('one side of the scope', () => {
    test('reads the lens of a side, and names its biome part', () => {
        const scope = { ...EMPTY_SCOPE, buyLens: 'food' } as const;
        expect(getScopeLens(scope, 'buy')).toBe('food');
        expect(getScopeLens(scope, 'pay')).toBeUndefined();
        expect(biomePart('buy')).toBe('buyBiome');
        expect(lensCountPart('pay')).toBe('pay');
    });
});

describe('createLensCountCheck', () => {
    const food = findLens('food');
    const collectibles = findLens('collectibles');
    const beef = plainTrade('BEEF');
    // In both Food and Collectables
    const notchApple = plainTrade('ENCHANTED_GOLDEN_APPLE');

    test('an excluded category counts what picking it would show: its own exclusion is ignored, the others apply', () => {
        if (!food || !collectibles) { throw new Error('missing lenses'); }
        const isCounted = createLensCountCheck({ ...EMPTY_SCOPE, excludedLenses: ['food', 'collectibles'] }, 'buy');
        expect(isCounted(beef, food)).toBe(true);
        expect(isCounted(notchApple, food)).toBe(false);
        expect(createLensCountCheck({ ...EMPTY_SCOPE, excludedLenses: ['food'] }, 'buy')(notchApple, food)).toBe(true);
        expect(lensCountPart('buy')).toBe('buyLenses');
    });
});
