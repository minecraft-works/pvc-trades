/**
 * Shared app setup for Playwright specs and BDD steps: serve shop data and
 * open the app.
 * @module tests/helpers/app
 */

import { expect, type Page } from '@playwright/test';

import { mockConfigRoute } from './test-config.js';

/**
 * Serve the test config and `data` as the shop data (`data.json`).
 * @param page - Page
 * @param data - Shop data in data.json shape
 */
export async function mockShopData(page: Page, data: unknown): Promise<void> {
    await mockConfigRoute(page);
    await page.route('**/data.json', route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(data),
    }));
}

/**
 * Wait until the app has started and lists trades.
 * @param page - Page
 */
export async function waitForTrades(page: Page): Promise<void> {
    await expect(page.locator('.search-container')).toBeVisible();
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
}

/**
 * Open the app (relative to the configured base URL) and wait for the trades.
 * @param page - Page
 * @param query - Query string, e.g. `?buy=beef`
 */
export async function openApp(page: Page, query = ''): Promise<void> {
    await page.goto(`./${query}`);
    await waitForTrades(page);
}
