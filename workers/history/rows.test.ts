import { describe, expect, test } from 'vitest';

import { numberOf, runs, text } from './rows.js';

describe('rows', () => {
    test('a text column reads as text, anything else as empty', () => {
        const row = { name: 'Chess', count: 3, missing: null };

        expect(text(row, 'name')).toBe('Chess');
        expect(text(row, 'count')).toBe('');
        expect(text(row, 'missing')).toBe('');
        expect(text(row, 'absent')).toBe('');
    });

    test('a number column reads as a finite number, anything else as undefined', () => {
        const row = { x: -56, nan: Number.NaN, infinite: Number.POSITIVE_INFINITY, text: '3' };

        expect(numberOf(row, 'x')).toBe(-56);
        expect(numberOf(row, 'nan')).toBeUndefined();
        expect(numberOf(row, 'infinite')).toBeUndefined();
        expect(numberOf(row, 'text')).toBeUndefined();
        expect(numberOf(row, 'absent')).toBeUndefined();
    });

    test('runs split a sorted list where its key changes, keeping the order', () => {
        const items = ['a1', 'a2', 'b1', 'c1', 'c2', 'a3'];

        expect(runs(items, item => item.slice(0, 1))).toEqual([['a1', 'a2'], ['b1'], ['c1', 'c2'], ['a3']]);
        expect(runs([], (item: string) => item)).toEqual([]);
    });
});
