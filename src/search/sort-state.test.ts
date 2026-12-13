import { describe, expect, test } from 'vitest';

import { createSortState } from './sort-state.js';

describe('createSortState', () => {
    test('sorts by Deal, best first, until a column is clicked', () => {
        expect([...createSortState().sorts]).toEqual([['dev', 'asc']]);
    });

    test('a clicked column sorts first, the others after it in their order', () => {
        const state = createSortState();
        state.clickColumn('distance');
        state.clickColumn('result-name');
        expect([...state.sorts]).toEqual([['result-name', 'asc'], ['distance', 'desc'], ['dev', 'asc']]);
    });

    test('a second click reverses a column, a third stops sorting by it', () => {
        const state = createSortState();
        state.clickColumn('stock');
        state.clickColumn('stock');
        expect(state.sorts.get('stock')).toBe('asc');
        state.clickColumn('stock');
        expect(state.sorts.has('stock')).toBe(false);
        expect([...state.sorts.keys()]).toEqual(['dev']);
    });

    test('the default Deal sort reverses on its first click', () => {
        const state = createSortState();
        const { sorts } = state;
        state.clickColumn('dev');
        expect(state.sorts).toBe(sorts);
        expect(sorts.get('dev')).toBe('desc');
    });
});
