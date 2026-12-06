/**
 * Unit tests for stores/search-scope-store.ts
 */
import { beforeEach, describe, expect, test } from 'vitest';

import { EMPTY_SCOPE } from '../search/scope.js';
import { searchScopeStore } from './search-scope-store.js';

describe('searchScopeStore', () => {
    beforeEach(() => { searchScopeStore.set(EMPTY_SCOPE); });

    test('picking an excluded category for Buying includes it again', () => {
        searchScopeStore.set({ ...EMPTY_SCOPE, excludedLenses: ['food', 'mapart'] });
        searchScopeStore.setLens('buy', 'food');
        expect(searchScopeStore.get()).toMatchObject({ buyLens: 'food', excludedLenses: ['mapart'] });
        searchScopeStore.setLens('pay', 'mapart');
        expect(searchScopeStore.get().excludedLenses).toEqual(['mapart']);
    });

    test('swapping moves the Paying category to Buying and stops excluding it there', () => {
        searchScopeStore.set({ ...EMPTY_SCOPE, buyLens: 'gear', payLens: 'food', excludedLenses: ['food', 'mapart'] });
        searchScopeStore.swapLenses();
        expect(searchScopeStore.get()).toMatchObject({ buyLens: 'food', payLens: 'gear', excludedLenses: ['mapart'] });
    });
});
