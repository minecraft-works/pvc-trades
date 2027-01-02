/**
 * Step definitions for leaving out terms and categories, and hiding shops and owners
 */
import { expect } from '@playwright/test';

import { STORAGE_KEYS } from '../../src/constants/storage-keys';
import { Given, Then, When } from './fixtures';

const TRADE_ROW = '.trade-row';
const WANT_MENU = '#searchWant-suggestions';

// Saved before the app loads, so it reads the hidden shops at startup (ADR-042)
Given('I hid all shops of {string} on an earlier visit', async ({ page }, owner: string) => {
    await page.addInitScript(({ key, value }) => {
        try {
            if (localStorage.getItem(key) === null) { localStorage.setItem(key, value); }
        } catch { /* about:blank has no storage */ }
    }, { key: STORAGE_KEYS.HIDDEN_SHOPS, value: JSON.stringify([{ owner }]) });
});

When('I tick {string} in the menu', async ({ page }, label: string) => {
    const row = page.locator(`${WANT_MENU} .search-suggestion-toggle`, { hasText: label });
    await row.click();
    // Ticked in place: the list stays open for the next one; Esc goes back to the menu, then closes it
    await expect(row).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator(WANT_MENU)).toBeHidden();
});

Then('the {string} pill should be shown', async ({ page }, text: string) => {
    await expect(page.locator('#scope-pills .scope-pill', { hasText: text })).toBeVisible();
});

Then('no trade should sell {string}', async ({ page }, name: string) => {
    await expect(page.locator(TRADE_ROW).first()).toBeVisible();
    await expect(page.locator(`${TRADE_ROW} .result-name`, { hasText: name })).toHaveCount(0);
});

When('I right-click the {string} trade', async ({ page }, name: string) => {
    await page.locator(TRADE_ROW).filter({ has: page.locator('.result-name', { hasText: name }) }).first().click({ button: 'right' });
    await expect(page.locator('.context-menu')).toBeVisible();
});

When('I choose {string} in the hint', async ({ page }, label: string) => {
    await page.locator('.no-results-action', { hasText: label }).click();
});
