import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import { getTradeKey } from '../trade-key.js';
import type { Trade } from '../types.js';
import type { DeviationResult } from './deviation.js';
import { SPAWN_ORIGIN } from './nearby.js';
import { collectResults, isExcludedByQuickFilters, isOutsidePlace, pickBestResults, type QuickFilterLookups } from './result-filters.js';
import { EMPTY_SCOPE, NO_FILTERS } from './scope.js';
import type { FilterResult } from './trade-filter.js';

const DIAMOND = 'Diamond';

const deal = (percent: number, basis: DeviationResult['basis'] = 'market'): DeviationResult => ({ percent, basis, ratio: 1 + percent / 100, text: `${percent}%`, isGood: percent < 0 });

function lookups(deviations: ReadonlyMap<Trade, DeviationResult>, newKeys: ReadonlySet<string> = new Set()): QuickFilterLookups {
    const getDeviation = (trade: Trade): DeviationResult | undefined => deviations.get(trade);
    return { getNewTradeKeys: () => newKeys, getDeviation: () => getDeviation };
}

function asResult(trade: Trade, displayName = trade.resultName): FilterResult {
    return { trade, displayName, matchResult: true, matchCost: false, displayAmount: trade.resultAmount };
}

describe('isOutsidePlace', () => {
    const annsDiamonds = { ...createTrade(1, 9, DIAMOND, 5), shopOwner: 'Ann', shopName: 'Gems', x: 3000 };

    test('keeps everything without a shop or Nearby filter', () => {
        expect(isOutsidePlace(annsDiamonds, EMPTY_SCOPE, SPAWN_ORIGIN)).toBe(false);
    });

    test('leaves out other owners and shops, and shops beyond the radius', () => {
        expect(isOutsidePlace(annsDiamonds, { ...EMPTY_SCOPE, shop: { owner: 'ann' } }, SPAWN_ORIGIN)).toBe(false);
        expect(isOutsidePlace(annsDiamonds, { ...EMPTY_SCOPE, shop: { owner: 'Ann', shop: 'Tools' } }, SPAWN_ORIGIN)).toBe(true);
        expect(isOutsidePlace(annsDiamonds, { ...EMPTY_SCOPE, nearby: { radius: 1000, origin: 'spawn' } }, SPAWN_ORIGIN)).toBe(true);
        expect(isOutsidePlace(annsDiamonds, { ...EMPTY_SCOPE, nearby: { radius: 5000, origin: 'spawn' } }, SPAWN_ORIGIN)).toBe(false);
    });
});

describe('isExcludedByQuickFilters', () => {
    const cheap = createTrade(1, 1, DIAMOND, 5);
    const fair = createTrade(1, 9, DIAMOND, 5);
    const guessed = createTrade(1, 2, DIAMOND, 5);
    const full = { ...createTrade(1, 1, DIAMOND, 5), chestFull: true };
    const deviations = new Map([[cheap, deal(-80)], [fair, deal(0)], [guessed, deal(-90, 'estimate')], [full, deal(-80)]]);

    test('keeps every trade without trade filters', () => {
        expect(isExcludedByQuickFilters(fair, NO_FILTERS, lookups(deviations))).toBe(false);
    });

    test('Deals only keeps deals judged by enough shops, in a chest that is not full', () => {
        const dealsOnly = { ...NO_FILTERS, dealsOnly: true };
        expect([cheap, fair, guessed, full, createTrade(1, 3, DIAMOND, 5)].map(trade => isExcludedByQuickFilters(trade, dealsOnly, lookups(deviations))))
            .toEqual([false, true, true, true, true]);
    });

    test('New only keeps the new trades, Shulkers only the trades of filled shulker boxes', () => {
        expect(isExcludedByQuickFilters(cheap, { ...NO_FILTERS, newOnly: true }, lookups(deviations, new Set([getTradeKey(cheap)])))).toBe(false);
        expect(isExcludedByQuickFilters(fair, { ...NO_FILTERS, newOnly: true }, lookups(deviations, new Set([getTradeKey(cheap)])))).toBe(true);
        const box = { ...cheap, resultItem: { type: 'SHULKER_BOX', name: '', amount: 1, lore: ['- 64x DIAMOND'] } };
        expect(isExcludedByQuickFilters(box, { ...NO_FILTERS, shulkersOnly: true }, lookups(deviations))).toBe(false);
        expect(isExcludedByQuickFilters(cheap, { ...NO_FILTERS, shulkersOnly: true }, lookups(deviations))).toBe(true);
    });
});

describe('collectResults', () => {
    test('keeps the matches inside the lenses outside hidden shops, and counts the others', () => {
        const [kept, excluded, unmatched, outside, hidden] = ['Kept', 'Excluded', 'Unmatched', 'Outside', 'Hidden'].map(name => createTrade(1, 1, name, 1));
        const collected = collectResults([kept, excluded, unmatched, outside, hidden].flatMap(trade => (trade ? [trade] : [])), {
            isExcluded: trade => trade === excluded,
            match: trade => (trade === unmatched ? undefined : asResult(trade)),
            isInside: trade => trade !== outside,
            isHidden: trade => trade === hidden,
        });
        expect(collected.results.map(result => result.trade)).toEqual([kept]);
        expect(collected).toMatchObject({ outsideLensCount: 1, hiddenCount: 1 });
    });
});

describe('pickBestResults', () => {
    test('keeps the best deal per item, never a full chest over one that can be bought', () => {
        const best = createTrade(1, 1, DIAMOND, 5);
        const worse = createTrade(1, 9, DIAMOND, 5);
        const full = { ...createTrade(1, 1, DIAMOND, 5), chestFull: true };
        const deviations = new Map([[best, deal(-50)], [worse, deal(10)], [full, deal(-90)]]);
        const picked = pickBestResults([worse, full, best].map(trade => asResult(trade)), trade => deviations.get(trade));
        expect(picked.map(result => result.trade)).toEqual([best]);
    });
});
