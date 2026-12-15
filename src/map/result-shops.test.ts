/**
 * Unit tests for the shops of the results map (src/map/result-shops.ts)
 */
import { describe, expect, test } from 'vitest';

import type { DeviationResult } from '../search/deviation.js';
import type { FilterResult } from '../search/trade-filter.js';
import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { aggregateResultShops, countShopsPerWorld, groupTone, pickStartWorld, type ResultShop } from './result-shops.js';

const at = (name: string, x: number, world = 'world', extra: Partial<Trade> = {}): Trade => ({ ...createTrade(1, 1, name, 1), x, y: 64, z: 0, world, ...extra });
const resultOf = (trade: Trade): FilterResult => ({ trade, matchResult: true, matchCost: false, displayName: trade.resultName, displayAmount: 1 });
const deviation = (percent: number, basis: DeviationResult['basis'] = 'market'): DeviationResult => ({
    percent, basis, ratio: 1 + percent / 100, text: `${String(percent)}%`, isGood: percent === 0 ? undefined : percent < 0,
});

describe('aggregateResultShops', () => {
    const cheap = at('Cheap', 0);
    const dear = at('Dear', 0);
    const full = at('Full', 100, 'world', { chestFull: true });
    const guess = at('Guess', 100);
    const unjudged = at('Unjudged', 200, 'world_nether');
    const deviations = new Map<Trade, DeviationResult>([
        [cheap, deviation(-30)], [dear, deviation(40)], [full, deviation(-90)], [guess, deviation(-60, 'estimate')],
    ]);
    const results = [dear, full, cheap, unjudged, guess].map(trade => resultOf(trade));

    test('one shop per location, in the results\' order, with its trades', () => {
        const { shops, total } = aggregateResultShops(results, trade => deviations.get(trade), 10);
        expect(total).toBe(3);
        expect(shops.map(shop => shop.results.map(result => result.trade.resultName))).toEqual([['Dear', 'Cheap'], ['Full', 'Guess'], ['Unjudged']]);
    });

    test('a shop takes its best deal, leaving out full chests and estimates', () => {
        const { shops } = aggregateResultShops(results, trade => deviations.get(trade), 10);
        expect(shops.map(shop => [shop.best?.percent, shop.tone])).toEqual([[-30, 'good'], [undefined, 'none'], [undefined, 'none']]);
        expect(aggregateResultShops([resultOf(dear)], trade => deviations.get(trade), 10).shops[0]?.tone).toBe('bad');
    });

    test('keeps the first shops up to the cap and counts them all', () => {
        const { shops, total } = aggregateResultShops(results, trade => deviations.get(trade), 2);
        expect(shops).toHaveLength(2);
        expect(total).toBe(3);
    });

    test('finds the focused shop among the shops, past the cap, or not at all', () => {
        const getDeviation = deviations.get.bind(deviations);
        const within = aggregateResultShops(results, getDeviation, 10, { x: 100, y: 64, z: 0, world: 'world' });
        expect(within.focused).toBe(within.shops[1]);
        // The world's spelling doesn't matter
        const past = aggregateResultShops(results, getDeviation, 2, { x: 200, y: 64, z: 0, world: 'the_nether' });
        expect(past.shops).not.toContain(past.focused);
        expect(past.focused?.results.map(result => result.trade.resultName)).toEqual(['Unjudged']);
        expect(aggregateResultShops(results, getDeviation, 10, { x: 0, y: 65, z: 0, world: 'world' }).focused).toBeUndefined();
        expect(aggregateResultShops(results, getDeviation, 10).focused).toBeUndefined();
    });
});

const shopWith = (percent: number | undefined): ResultShop => {
    const best = percent === undefined ? undefined : deviation(percent);
    return { best, x: 0, y: 64, z: 0, world: 'world', shopName: undefined, shopOwner: undefined, results: [], tone: 'none' };
};

describe('groupTone', () => {
    test('a grouped dot takes the best deal among its shops', () => {
        expect(groupTone([shopWith(40), shopWith(undefined), shopWith(-5)])).toBe('good');
        expect(groupTone([shopWith(undefined), shopWith(40), shopWith(10)])).toBe('bad');
    });

    test('is not judged without a deal, or when the best is the market price', () => {
        expect(groupTone([shopWith(undefined), shopWith(undefined)])).toBe('none');
        expect(groupTone([shopWith(0), shopWith(40)])).toBe('none');
    });
});

describe('worlds', () => {
    const shops = [at('A', 0), at('B', 10), at('C', 20, 'world_nether')];

    test('are counted, the busiest first', () => {
        expect(countShopsPerWorld(shops)).toEqual([{ world: 'overworld', count: 2 }, { world: 'the_nether', count: 1 }]);
    });

    test('the map opens on the origin\'s world when it has shops, else the busiest', () => {
        const worlds = countShopsPerWorld(shops);
        expect(pickStartWorld(worlds, 'world_nether')).toBe('the_nether');
        expect(pickStartWorld(worlds, 'the_end')).toBe('overworld');
        expect(pickStartWorld(worlds, undefined)).toBe('overworld');
        expect(pickStartWorld([], undefined)).toBe('overworld');
    });
});
