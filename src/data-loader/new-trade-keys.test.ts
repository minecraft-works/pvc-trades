import { describe, expect, test } from 'vitest';

import { createNewTradeKeys } from './new-trade-keys.js';

describe('createNewTradeKeys', () => {
    test('shows the server\'s new trades instead of the local ones, plus the trades that appeared in this visit', () => {
        const newTrades = createNewTradeKeys();
        newTrades.setLocal(['local']);
        expect([...newTrades.get()]).toEqual(['local']);

        newTrades.setServer(['server']);
        newTrades.addAppeared(['appeared']);

        expect([...newTrades.get()].toSorted((a, b) => a.localeCompare(b))).toEqual(['appeared', 'server']);
    });

    test('falls back to the local new trades when the server\'s are gone', () => {
        const newTrades = createNewTradeKeys();
        newTrades.setLocal(['local']);
        newTrades.setServer([]);
        expect(newTrades.get().size).toBe(0);

        newTrades.setServer(undefined);

        expect([...newTrades.get()]).toEqual(['local']);
    });

    test('keeps the same set until its keys change, and tells whether they did', () => {
        const newTrades = createNewTradeKeys();
        const before = newTrades.get();

        expect(newTrades.addAppeared([])).toBe(false);
        expect(newTrades.setLocal([])).toBe(false);
        expect(newTrades.get()).toBe(before);
        expect(newTrades.addAppeared(['a'])).toBe(true);
        expect(newTrades.addAppeared(['a'])).toBe(false);
        expect(newTrades.get()).not.toBe(before);
        expect(newTrades.get().has('a')).toBe(true);

        const withA = newTrades.get();
        expect(newTrades.setServer(['a'])).toBe(false);
        expect(newTrades.get()).toBe(withA);
        expect(newTrades.setServer(['b'])).toBe(true);
    });
});
