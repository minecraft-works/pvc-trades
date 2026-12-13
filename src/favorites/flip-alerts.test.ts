import { describe, expect, test } from 'vitest';

import { processTrade } from '../library.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { findFlips } from '../valuation/flips.js';
import { describeTopFlipChange, diffTopFlips, flipsAlertUrl, isFlipsAlertUrl, selectTopFlips, type TopFlip } from './flip-alerts.js';

function makeTrade(owner: string, x: number, gives: readonly [number, string], takes: readonly [number, string]): Trade {
    return processTrade(
        {
            resultItem: { type: gives[1], name: '', amount: gives[0] },
            item1: { type: takes[1], name: '', amount: takes[0] },
            stock: 10,
        },
        { shopOwner: owner, location: `${x}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

const flip = (name: string): TopFlip => ({ key: name, label: `${name} +1 Emerald` });
const a = flip('A');
const b = flip('B');
const c = flip('C');
const d = flip('D');

const CONVERSIONS: Readonly<BlockConversions> = {};

describe('selectTopFlips', () => {
    test('takes the best flips, named by item and profit', () => {
        const trades = [
            makeTrade('Ann', 0, [16, 'IRON_INGOT'], [1, 'EMERALD']),
            makeTrade('Ben', 300, [1, 'EMERALD'], [8, 'IRON_INGOT']),
            makeTrade('Cy', 600, [16, 'GOLD_INGOT'], [1, 'EMERALD']),
            makeTrade('Di', 900, [1, 'EMERALD'], [4, 'GOLD_INGOT']),
        ];
        const flips = findFlips(trades, { blockConversions: CONVERSIONS, getValue: name => (name === 'Emerald' ? 1 : undefined) });
        expect(selectTopFlips(flips, CONVERSIONS, 1)).toHaveLength(1);
        expect(selectTopFlips(flips, CONVERSIONS).map(top => top.label)).toEqual(['Gold ingot +7 Emerald', 'Iron ingot +5 Emerald']);
    });

    test('counts the same deal at several places once, so a pair selling out is no change', () => {
        const iron = (x: number): Trade => makeTrade('Ann', x, [16, 'IRON_INGOT'], [1, 'EMERALD']);
        const others = [
            makeTrade('Ben', 3000, [1, 'EMERALD'], [8, 'IRON_INGOT']),
            makeTrade('Cy', 600, [16, 'GOLD_INGOT'], [1, 'EMERALD']),
            makeTrade('Di', 900, [1, 'EMERALD'], [4, 'GOLD_INGOT']),
        ];
        const options = { blockConversions: CONVERSIONS, getValue: (name: string) => (name === 'Emerald' ? 1 : undefined) };
        // Iron at three of Ann's shops: one entry of the top 3, not three
        const before = selectTopFlips(findFlips([iron(0), iron(100), iron(200), ...others], options), CONVERSIONS);
        const after = selectTopFlips(findFlips([iron(100), ...others], options), CONVERSIONS);

        expect(before.map(top => top.label)).toEqual(['Gold ingot +7 Emerald', 'Iron ingot +5 Emerald']);
        expect(diffTopFlips(before, after)).toEqual({ added: [], removed: [] });
    });
});

describe('diffTopFlips', () => {
    test('reports flips that entered and left', () => {
        expect(diffTopFlips([a, b, c], [a, b, d])).toEqual({ added: [d], removed: [c] });
        expect(diffTopFlips([a, b], [a, b, c])).toEqual({ added: [c], removed: [] });
        expect(diffTopFlips([a, b, c], [a, c])).toEqual({ added: [], removed: [b] });
    });

    test('ignores flips that only changed place', () => {
        expect(diffTopFlips([a, b, c], [c, a, b])).toEqual({ added: [], removed: [] });
    });
});

describe('describeTopFlipChange', () => {
    test('lists what is new and what is gone', () => {
        expect(describeTopFlipChange({ added: [d], removed: [c] })).toEqual({
            message: '🔔 Top 3 flips changed. New: D +1 Emerald. Gone: C +1 Emerald',
            title: 'Top 3 flips changed',
            body: 'New: D +1 Emerald. Gone: C +1 Emerald',
        });
        expect(describeTopFlipChange({ added: [], removed: [c] }).body).toBe('Gone: C +1 Emerald');
    });

    test('cuts long names, which come from a public feed', () => {
        const long = { key: 'x', label: 'x'.repeat(500) };
        const text = describeTopFlipChange({ added: [long], removed: [] });
        for (const part of [text.message, text.title, text.body]) { expect(part.length).toBeLessThanOrEqual(120); }
    });
});

describe('flip notification url', () => {
    test('marks the app url, and keeps searches apart', () => {
        const url = flipsAlertUrl('https://a.io/app/');
        expect(url).toBe('https://a.io/app/?flips=1');
        expect(isFlipsAlertUrl(url)).toBe(true);
        expect(isFlipsAlertUrl('https://a.io/app/?buy=elytra')).toBe(false);
        expect(isFlipsAlertUrl('not a url')).toBe(false);
    });
});
