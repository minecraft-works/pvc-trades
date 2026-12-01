/**
 * Data refresh and new items step definitions
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import {
    createDynamicDataMock,
    type DynamicDataMock,
    type MockShop,
    setupDynamicDataMock,
    setupFastRefreshConfig,
} from '../../tests/helpers/data-refresh-mocks';
import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { mockConfigRoute, type TestConfigOverrides } from '../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { waitForAnimationFrames } from './helpers/page';

// ============================================================================
// Constants
// ============================================================================

const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_NEW_TRADE = '.trade-row.new-item, .trade-row[data-new="true"]';
const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';

/** Shop data mock of each page, to add trades and count fetches */
const dataMocks = new WeakMap<Page, DynamicDataMock>();

/** Fetches made by the time the app finished loading */
const fetchCountsAtLoad = new WeakMap<Page, number>();

/**
 * The shop data mock of a page.
 * @param page
 */
function dataMockOf(page: Page): DynamicDataMock {
    const mock = dataMocks.get(page);
    if (!mock) { throw new Error('The dynamic data mock is not set up'); }
    return mock;
}

/**
 * Add shops to the mocked feed and let the app refresh its data.
 * The dev build exposes refreshShopData(), which resolves once the new data
 * has been processed and the search re-run; the next frames draw it.
 * @param page
 * @param shops
 */
async function refreshWithShops(page: Page, shops: readonly MockShop[]): Promise<void> {
    const mock = dataMockOf(page);
    for (const shop of shops) { mock.addShop(shop); }
    await page.evaluate(() => globalThis.refreshShopData());
    await waitForAnimationFrames(page);
}

/**
 * A shop at a distinct location selling one item.
 * @param options
 * @param options.name
 * @param options.location
 * @param options.result
 * @param options.cost
 */
function newShop(options: { name: string; location: string; result: MockShop['recipes'][number]['resultItem']; cost: MockShop['recipes'][number]['item1'] }): MockShop {
    return {
        shopName: options.name,
        shopOwner: 'NewOwner',
        location: options.location,
        world: 'World',
        recipes: [{ resultItem: options.result, item1: options.cost, stock: 10 }],
    };
}

/**
 * Minecraft item type of a display name, e.g. "Coal Block" → "COAL_BLOCK".
 * @param itemName
 */
function itemType(itemName: string): string {
    return itemName.toUpperCase().replaceAll(' ', '_');
}

/**
 * Load the app with the dynamic shop data mock, refreshing every minute on Playwright's clock
 * @param page
 * @param config - Config overrides, e.g. a history Worker
 */
async function loadWithDynamicData(page: Page, config: TestConfigOverrides): Promise<void> {
    const mock = createDynamicDataMock();
    dataMocks.set(page, mock);

    // Refresh timers run on Playwright's clock, so scenarios fast-forward instead of waiting
    await page.clock.install();
    await setupColoredTileMocks(page);
    await mockConfigRoute(page, { dataRefreshMs: 60_000, ...config });
    await setupDynamicDataMock(page, mock);

    await page.goto('/');
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
    // The dashboard loads on demand after the rows show and saves the snapshot of this first visit: later visits compare with it
    await expect.poll(() => page.evaluate(() => localStorage.getItem('shop-trades-snapshot-dev4')), { message: 'saved snapshot' }).not.toBeNull();
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the app is loaded with dynamic mock data', async ({ page }) => {
    await loadWithDynamicData(page, {});
});

Given('the app is loaded with dynamic mock data and price history', async ({ page }) => {
    await loadWithDynamicData(page, { historyUrl: HISTORY_URL });
});

Given('there are {int} trades initially', async ({ page }, expectedCount: number) => {
    await expect(page.locator(SELECTOR_TRADE_ROW)).toHaveCount(expectedCount);
});

Given('the refresh interval is set to {int} seconds', async ({ page }, seconds: number) => {
    await setupFastRefreshConfig(page, seconds * 1000);
    await page.reload();
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
    fetchCountsAtLoad.set(page, dataMockOf(page).fetchCount);
});

// ============================================================================
// WHEN Steps
// ============================================================================

When(String.raw`the shop data refreshes with {int} new trade\(s)`, async ({ page }, newTradeCount: number) => {
    const shops = Array.from({ length: newTradeCount }, (_, index) => newShop({
        name: `New Shop ${index}`,
        location: `${500 + index * 50}.0, 64.0, ${500 + index * 50}.0`,
        result: { type: 'GOLD_INGOT', name: 'Gold Ingot', amount: 4 },
        cost: { type: 'EMERALD', name: 'Emerald', amount: 1 },
    }));
    await refreshWithShops(page, shops);
});

When(String.raw`the shop data refreshes with {int} new trade\(s) for {string}`, async ({ page }, _count: number, itemName: string) => {
    await refreshWithShops(page, [newShop({
        name: `New ${itemName} Shop`,
        location: '600.0, 64.0, 600.0',
        result: { type: itemType(itemName), name: itemName, amount: 1 },
        cost: { type: 'EMERALD', name: 'Emerald', amount: 10 },
    })]);
});

When('the shop data refreshes with a new {string} trade', async ({ page }, itemName: string) => {
    await refreshWithShops(page, [newShop({
        name: `New ${itemName} Shop`,
        location: '700.0, 64.0, 700.0',
        result: { type: itemType(itemName), name: itemName, amount: 1 },
        // Iron as cost avoids matching common search terms
        cost: { type: 'IRON_INGOT', name: 'Iron Ingot', amount: 5 },
    })]);
});

When('the shop data refreshes', async ({ page }) => {
    await refreshWithShops(page, []);
});

When('the data refresh fails with a network error', async ({ page }) => {
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, route => route.abort('failed'));
    await page.evaluate(() => globalThis.refreshShopData());
});

When('I scroll to view the new trade', async ({ page }) => {
    await page.locator(SELECTOR_NEW_TRADE).first().scrollIntoViewIfNeeded();
});

When('I refresh the page', async ({ page }) => {
    await page.reload();
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('I should see {int} total trades', async ({ page }, expectedCount: number) => {
    await expect(page.locator(SELECTOR_TRADE_ROW)).toHaveCount(expectedCount);
});

Then('the new trades should be highlighted', async ({ page }) => {
    await expect(page.locator(SELECTOR_NEW_TRADE).first()).toBeVisible();
});

Then('the {string} trade should have a {string} indicator', async ({ page }, itemName: string, indicatorType: string) => {
    const tradeRow = page.locator(SELECTOR_TRADE_ROW).filter({ hasText: itemName }).first();
    await expect(tradeRow).toBeVisible();
    if (indicatorType === 'new') {
        await expect(tradeRow).toHaveClass(/new-item/);
    }
});

Then('the new trades should still be highlighted', async ({ page }) => {
    await expect(page.locator(SELECTOR_NEW_TRADE).first()).toBeVisible();
});

Then('I should not see the new {string} trade', async ({ page }, itemName: string) => {
    await expect(page.locator(SELECTOR_TRADE_ROW).filter({ hasText: itemName })).toHaveCount(0);
});

Then('clearing the search should show the new {string} trade', async ({ page }, itemName: string) => {
    await page.locator('#searchWant').fill('');
    await expect(page.locator(SELECTOR_TRADE_ROW).filter({ hasText: itemName })).toBeVisible();
});

Then('my cart should still contain the trade', async ({ page }) => {
    await expect(page.locator('#cart-badge:not(.hidden)')).toBeVisible();
});

Then('the cart badge should still show {string}', async ({ page }, expectedCount: string) => {
    await expect(page.locator('#cart-badge')).toHaveText(expectedCount);
});

Then('the existing trades should still be visible', async ({ page }) => {
    await expect(page.locator(SELECTOR_TRADE_ROW)).toHaveCount(dataMockOf(page).shops.length);
});

Then('the data freshness note should say the refresh failed', async ({ page }) => {
    await expect(page.locator('#data-freshness')).toContainText('refresh failed');
});

Then('no error message should be shown to the user', async ({ page }) => {
    await expect(page.locator('.error-message, .error-dialog, [role="alert"]')).toHaveCount(0);
});

Then('the data should have been fetched again', async ({ page }) => {
    const fetchCountAtLoad = fetchCountsAtLoad.get(page) ?? 1;
    await expect.poll(() => dataMockOf(page).fetchCount, { message: 'shop data fetches' }).toBeGreaterThan(fetchCountAtLoad);
});

Then('I should see only {int} trades', async ({ page }, expectedCount: number) => {
    await expect(page.locator(SELECTOR_TRADE_ROW).filter({ visible: true })).toHaveCount(expectedCount);
});
