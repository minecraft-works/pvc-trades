/**
 * Step definitions for the Nearby filter (ADR-041). The live player stream is
 * mocked in live-players-stream.steps.ts.
 */
import { expect, type Page } from '@playwright/test';

import { Given, Then, When } from './fixtures';

const WANT = '#searchWant';
const WANT_MENU = '#searchWant-suggestions';
const NEARBY_PILL = '#scope-pills [data-pill="nearby"]';

Given('my player name is {string}', async ({ page }, name: string) => {
    await page.addInitScript((saved) => { localStorage.setItem('shop-trades-nav-player', saved); }, name);
});

/**
 * Open the Nearby submenu of the Buying field and wait for its rows, which load on demand
 * @param page - Page
 */
async function openNearbyMenu(page: Page): Promise<void> {
    await page.locator(WANT).click();
    await page.locator(`${WANT_MENU} .search-suggestion-submenu`, { hasText: 'Nearby' }).click();
    await expect(page.locator(`${WANT_MENU} .search-suggestion-action`).first()).toBeVisible();
}

When('I pick {string} under Nearby in the Buying menu', async ({ page }, label: string) => {
    await openNearbyMenu(page);
    await page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: label }).click();
});

When('I type {string} in the Nearby menu and pick {string}', async ({ page }, name: string, label: string) => {
    await openNearbyMenu(page);
    await page.keyboard.type(name);
    await page.locator(`${WANT_MENU} .search-suggestion-action`, { hasText: label }).click();
});

When('I remove the Nearby pill', async ({ page }) => {
    await page.locator(`${NEARBY_PILL} .scope-pill-clear`).click();
});

Then('the Nearby pill reads {string}', async ({ page }, text: string) => {
    await expect(page.locator(`${NEARBY_PILL} .scope-pill-body`)).toHaveText(text);
});

Then('the Nearby pill explains {string}', async ({ page }, text: string) => {
    await expect.poll(() => page.locator(`${NEARBY_PILL} .scope-pill-body`).getAttribute('title')).toContain(text);
});

Then('the {string} trade is {int} blocks away', async ({ page }, item: string, blocks: number) => {
    const row = page.locator('.trade-row', { hasText: item }).first();
    await expect(row.locator('.distance')).toHaveText(String(blocks));
});

Then('the Dist column measures from {string}', async ({ page }, origin: string) => {
    await expect.poll(() => page.locator('#table-header .distance-header').getAttribute('title')).toContain(`from ${origin}`);
});

Then('the Route tab\'s player name is {string}', async ({ page }, name: string) => {
    await expect(page.locator('#player-name-input')).toHaveValue(name);
});
