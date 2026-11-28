import { describe, expect, test } from 'vitest';

import { TradeSelection } from './trade-selection.js';

const KEYS = ['a', 'b', 'c', 'd', 'e'];
const selected = (selection: TradeSelection): string[] => KEYS.filter(key => selection.has(key));

describe('TradeSelection', () => {
    test('toggle adds and removes a trade', () => {
        const selection = new TradeSelection();
        selection.toggle('b');
        selection.toggle('d');
        selection.toggle('b');
        expect(selected(selection)).toEqual(['d']);
    });

    test('a range runs from the anchor set by the last toggle', () => {
        const selection = new TradeSelection();
        selection.toggle('b');
        selection.selectRange(KEYS, 'd');
        expect(selected(selection)).toEqual(['b', 'c', 'd']);
    });

    test('a range can shrink and run backwards from the same anchor', () => {
        const selection = new TradeSelection();
        selection.toggle('c');
        selection.selectRange(KEYS, 'e');
        selection.selectRange(KEYS, 'd');
        expect(selected(selection)).toEqual(['c', 'd']);
        selection.selectRange(KEYS, 'a');
        expect(selected(selection)).toEqual(['a', 'b', 'c']);
    });

    test('without an anchor a range starts at `from`, or at the trade itself', () => {
        const selection = new TradeSelection();
        selection.selectRange(KEYS, 'c', 'b');
        expect(selected(selection)).toEqual(['b', 'c']);
        const other = new TradeSelection();
        other.selectRange(KEYS, 'c');
        expect(selected(other)).toEqual(['c']);
    });

    test('retain drops trades that are gone, including the anchor', () => {
        const selection = new TradeSelection();
        selection.toggle('b');
        selection.selectRange(KEYS, 'd');
        selection.retain(new Set(['c', 'd']));
        expect(selected(selection)).toEqual(['c', 'd']);
        selection.selectRange(KEYS, 'e', 'd');
        expect(selected(selection)).toEqual(['d', 'e']);
    });

    test('select all and clear', () => {
        const selection = new TradeSelection();
        selection.selectAll(KEYS);
        expect(selection.size).toBe(5);
        selection.clear();
        expect(selection.size).toBe(0);
    });
});
