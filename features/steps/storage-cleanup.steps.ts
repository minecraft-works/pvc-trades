/**
 * Step definitions for the cleanup of the localStorage keys of removed features
 */
import { expect } from '@playwright/test';

import { OBSOLETE_STORAGE_KEYS, STORAGE_KEYS } from '../../src/constants/storage-keys';
import { Given, Then } from './fixtures';

const KEPT_VALUES: Readonly<Record<string, string>> = {
    [STORAGE_KEYS.CART]: '[]',
    [STORAGE_KEYS.FAVORITES]: '[]',
};

Given('the browser holds the snapshots of the removed daily deals dashboard', async ({ page }) => {
    await page.addInitScript(({ obsolete, kept }) => {
        try {
            for (const key of obsolete) { localStorage.setItem(key, '{"keys":[],"snapshots":[]}'); }
            for (const [key, value] of Object.entries(kept)) { localStorage.setItem(key, value); }
        } catch { /* about:blank has no storage */ }
    }, { obsolete: [...OBSOLETE_STORAGE_KEYS], kept: KEPT_VALUES });
});

Then('the browser should hold no snapshots of the daily deals dashboard', async ({ page }) => {
    const remaining = (): Promise<string[]> => page.evaluate(
        (keys) => keys.filter(key => localStorage.getItem(key) !== null),
        [...OBSOLETE_STORAGE_KEYS],
    );
    await expect.poll(remaining).toEqual([]);
});

Then('my cart and watchlist should still be saved', async ({ page }) => {
    const saved = await page.evaluate(
        (keys) => keys.map(key => localStorage.getItem(key)),
        Object.keys(KEPT_VALUES),
    );
    expect(saved.every(value => value !== null)).toBe(true);
});
