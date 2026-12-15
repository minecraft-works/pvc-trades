import { describe, expect, test, vi } from 'vitest';

import type { PriceWindow } from '../history/price-trend.js';
import { buildHiddenHint, buildLensHint, buildPriceChangeHint, type PriceChangeHintContext } from './empty-results-hints.js';
import { EMPTY_SCOPE } from './scope.js';

const HOUR = 3600;
const NOW = Date.UTC(2026, 11, 13, 12);

function context(trends: Partial<PriceChangeHintContext['trends']>, overrides: Partial<PriceChangeHintContext> = {}): PriceChangeHintContext {
    return {
        trends: { history: undefined, settled: true, has: (_window: PriceWindow) => false, ...trends },
        historyConfigured: true,
        now: NOW,
        removeFilter: vi.fn(),
        ...overrides,
    };
}

describe('buildLensHint', () => {
    test('tells how many matches the lenses and excluded lenses hide, with Show all', () => {
        const showAll = vi.fn();
        const hint = buildLensHint(3, { ...EMPTY_SCOPE, buyLens: 'redstone', excludedLenses: ['mapart'] }, showAll);
        expect(hint?.message).toMatch(/^3 matching trades outside .+ or in .+$/);
        hint?.action?.run();
        expect(showAll).toHaveBeenCalledOnce();
    });

    test('says nothing when no lens hides a match', () => {
        expect(buildLensHint(0, { ...EMPTY_SCOPE, buyLens: 'redstone' }, vi.fn())).toBeUndefined();
        expect(buildLensHint(3, EMPTY_SCOPE, vi.fn())).toBeUndefined();
    });
});

describe('buildHiddenHint', () => {
    test('tells how many matches are in hidden shops', () => {
        expect(buildHiddenHint(1, vi.fn())).toMatchObject({ message: '1 matching trade in shops you hid', action: { label: 'Hidden shops' } });
        expect(buildHiddenHint(1234, vi.fn())?.message).toBe(`${(1234).toLocaleString()} matching trades in shops you hid`);
        expect(buildHiddenHint(0, vi.fn())).toBeUndefined();
    });
});

describe('buildPriceChangeHint', () => {
    const dropped = { ...EMPTY_SCOPE, priceChange: { direction: 'down', window: '24h' } } as const;

    test('the lens hint goes first, and no filter means no hint', () => {
        const lensHint = { message: 'lenses' };
        expect(buildPriceChangeHint(dropped, lensHint, context({}))).toBe(lensHint);
        expect(buildPriceChangeHint(EMPTY_SCOPE, undefined, context({}))).toBeUndefined();
    });

    test('says nothing when the window has trends: nothing matches the filter', () => {
        expect(buildPriceChangeHint(dropped, undefined, context({ has: () => true }))).toBeUndefined();
    });

    test('waits, without a way out, while the history Worker has not answered', () => {
        const hint = buildPriceChangeHint(dropped, undefined, context({ settled: false }));
        expect(hint?.message).toBeTruthy();
        expect(hint?.action).toBeUndefined();
    });

    test('offers to remove the filter when the window has no trends yet', () => {
        const removeFilter = vi.fn();
        const history = { since: NOW / 1000 - HOUR, to: NOW / 1000 };
        const hint = buildPriceChangeHint(dropped, undefined, context({ history }, { removeFilter }));
        expect(hint?.action?.label).toBe('Remove filter');
        hint?.action?.run();
        expect(removeFilter).toHaveBeenCalledOnce();
    });
});
