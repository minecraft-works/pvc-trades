import { describe, expect, test } from 'vitest';

import { NEW_TRADES } from '../constants.js';
import { createNewTradeKeys } from './new-trade-keys.js';

const NOW = 1_800_000_000_000;
const HOUR_MS = 3_600_000;

/**
 * A server answer that covers nothing that appeared in the visit
 * @param keys - Its new trades
 * @returns The answer as the tracker takes it
 */
function server(...keys: string[]): { keys: string[]; coveredBefore: number } {
    return { keys, coveredBefore: 0 };
}

describe('createNewTradeKeys', () => {
    test('shows the server\'s new trades instead of the local ones, plus the trades that appeared in this visit', () => {
        const newTrades = createNewTradeKeys();
        newTrades.setLocal(['local']);
        expect([...newTrades.get()]).toEqual(['local']);

        newTrades.setServer(server('server'));
        newTrades.addAppeared(['appeared'], NOW);

        expect([...newTrades.get()].toSorted((a, b) => a.localeCompare(b))).toEqual(['appeared', 'server']);
    });

    test('falls back to the local new trades when the server\'s are gone', () => {
        const newTrades = createNewTradeKeys();
        newTrades.setLocal(['local']);
        newTrades.setServer(server());
        expect(newTrades.get().size).toBe(0);

        newTrades.setServer(undefined);

        expect([...newTrades.get()]).toEqual(['local']);
    });

    test('keeps the same set until its keys change, and tells whether they did', () => {
        const newTrades = createNewTradeKeys();
        const before = newTrades.get();

        expect(newTrades.addAppeared([], NOW)).toBe(false);
        expect(newTrades.setLocal([])).toBe(false);
        expect(newTrades.get()).toBe(before);
        expect(newTrades.addAppeared(['a'], NOW)).toBe(true);
        expect(newTrades.addAppeared(['a'], NOW)).toBe(false);
        expect(newTrades.get()).not.toBe(before);
        expect(newTrades.get().has('a')).toBe(true);

        const withA = newTrades.get();
        expect(newTrades.setServer(server('a'))).toBe(false);
        expect(newTrades.get()).toBe(withA);
        expect(newTrades.setServer(server('b'))).toBe(true);
    });

    test('a trade that appeared in this visit is new for 24 hours from when it first appeared', () => {
        const newTrades = createNewTradeKeys();
        newTrades.addAppeared(['a'], NOW);
        newTrades.addAppeared(['a', 'b'], NOW + HOUR_MS);

        expect(newTrades.expire(NOW + NEW_TRADES.MAX_AGE_MS - 1)).toBe(false);
        expect(newTrades.expire(NOW + NEW_TRADES.MAX_AGE_MS)).toBe(true);
        expect([...newTrades.get()]).toEqual(['b']);
        newTrades.expire(NOW + HOUR_MS + NEW_TRADES.MAX_AGE_MS);
        expect(newTrades.get().size).toBe(0);
    });

    test('a server answer that covers a trade that appeared in this visit takes it over', () => {
        const newTrades = createNewTradeKeys();
        newTrades.addAppeared(['listed'], NOW);
        newTrades.addAppeared(['too recent'], NOW + 2 * HOUR_MS);
        newTrades.addAppeared(['sold out since'], NOW);

        const changed = newTrades.setServer({ keys: ['listed'], coveredBefore: NOW + HOUR_MS });

        expect(changed).toBe(true);
        expect([...newTrades.get()].toSorted((a, b) => a.localeCompare(b))).toEqual(['listed', 'too recent']);
        // Once the server's 24 hours are over, the visit no longer keeps it new
        newTrades.setServer({ keys: [], coveredBefore: NOW + HOUR_MS });
        expect([...newTrades.get()]).toEqual(['too recent']);
    });
});
