/**
 * Unit tests for the shops of the results map (src/map/result-shops.ts)
 */
import { describe, expect, test } from 'vitest';

import type { DeviationResult } from '../search/deviation.js';
import type { FilterResult } from '../search/trade-filter.js';
import { createTrade } from '../test-fixtures.js';
import type { Trade } from '../types.js';
import { aggregateResultShops, countShopsPerWorld, pickStartWorld, toShopWithoutResults } from './result-shops.js';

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
        const { shops } = aggregateResultShops(results, trade => deviations.get(trade));
        expect(shops.map(shop => shop.results.map(result => result.trade.resultName))).toEqual([['Dear', 'Cheap'], ['Full', 'Guess'], ['Unjudged']]);
    });

    test('a shop takes its best deal, leaving out full chests and estimates', () => {
        const { shops } = aggregateResultShops(results, trade => deviations.get(trade));
        expect(shops.map(shop => shop.best?.percent)).toEqual([-30, undefined, undefined]);
        expect(aggregateResultShops([resultOf(dear)], trade => deviations.get(trade)).shops[0]?.best?.percent).toBe(40);
    });

    test('an admin shop is drawn as one, whatever its deals', () => {
        const admin = at('Voucher', 300, 'world', { shopOwner: 'Server Admins' });
        const { shops } = aggregateResultShops([resultOf(cheap), resultOf(admin)], trade => deviations.get(trade));
        expect(shops.map(shop => shop.kind)).toEqual(['player', 'admin']);
        expect(toShopWithoutResults({ x: 0, y: 64, z: 0, world: 'world', shopName: 'Bulk', shopOwner: 'Server Admins' }).kind).toBe('admin');
    });

    test('finds the focused shop among the shops, or not at all', () => {
        const getDeviation = deviations.get.bind(deviations);
        const within = aggregateResultShops(results, getDeviation, { x: 100, y: 64, z: 0, world: 'world' });
        expect(within.focused).toBe(within.shops[1]);
        // The world's spelling doesn't matter
        const nether = aggregateResultShops(results, getDeviation, { x: 200, y: 64, z: 0, world: 'the_nether' });
        expect(nether.focused).toBe(nether.shops[2]);
        expect(aggregateResultShops(results, getDeviation, { x: 0, y: 65, z: 0, world: 'world' }).focused).toBeUndefined();
        expect(aggregateResultShops(results, getDeviation).focused).toBeUndefined();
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
