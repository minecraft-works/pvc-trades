import { afterEach, describe, expect, test, vi } from 'vitest';

import type { RowTrend } from '../history/price-trend.js';
import type { TrendHistory } from '../search/price-window-availability.js';
import { EMPTY_SCOPE } from '../search/scope.js';
import type { FilterResult } from '../search/trade-filter.js';
import { createPriceChangeSubmenu, type PriceChangeMenuDeps } from './price-change-menu.js';

/** 2026-12-02 05:00 UTC: the history starts */
const SINCE = Date.UTC(2026, 11, 2, 5) / 1000;
const HOUR = 3600;

function noResult(): FilterResult | undefined {
    return;
}

function noTrend(): RowTrend | undefined {
    return;
}

function menuDeps(history?: TrendHistory): PriceChangeMenuDeps {
    return {
        getTrades: () => [],
        getScope: () => EMPTY_SCOPE,
        createSearchMatcher: () => noResult,
        setPriceChange: () => { /* Not picked here */ },
        getTrend: noTrend,
        getHistory: () => history,
    };
}

/**
 * The action rows of the submenu, by their label under "Price dropped"
 * @param deps - Menu dependencies
 * @returns Detail, spoken detail and whether disabled, per window label
 */
function dropped(deps: PriceChangeMenuDeps): Record<string, { detail: string; spoken: string | undefined; disabled: boolean | undefined }> {
    const rows = createPriceChangeSubmenu(deps).getEntries('').flatMap(entry => entry.kind === 'action' ? [entry.action] : []);
    return Object.fromEntries(rows.slice(0, 3).map(action => [action.label, { detail: action.detail, spoken: action.spokenDetail, disabled: action.disabled }]));
}

describe('price change submenu', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    test('shows counts for every window until it is known how long the history is', () => {
        expect(dropped(menuDeps())).toEqual({
            'Last hour': { detail: '0', spoken: '0 trades', disabled: false },
            'Last 24 hours': { detail: '0', spoken: '0 trades', disabled: false },
            'Last 7 days': { detail: '0', spoken: '0 trades', disabled: false },
        });
    });

    test('greys out the windows the history is too young for and says when they open', () => {
        vi.useFakeTimers({ now: Date.UTC(2026, 11, 2, 13), toFake: ['Date'] });

        const rows = dropped(menuDeps({ since: SINCE, to: SINCE + 8 * HOUR }));

        expect(rows['Last hour']).toEqual({ detail: '0', spoken: '0 trades', disabled: false });
        expect(rows['Last 24 hours']?.disabled).toBe(true);
        expect(rows['Last 24 hours']?.detail).toMatch(/^from tomorrow /);
        expect(rows['Last 24 hours']?.spoken).toBe(`available ${rows['Last 24 hours']?.detail ?? ''}`);
        expect(rows['Last 7 days']?.disabled).toBe(true);
        expect(rows['Last 7 days']?.detail).toMatch(/^from /);
    });

    test('enables every window once the history is a week old', () => {
        const rows = dropped(menuDeps({ since: SINCE, to: SINCE + 8 * 24 * HOUR }));

        expect(Object.values(rows).map(row => row.disabled)).toEqual([false, false, false]);
    });
});
