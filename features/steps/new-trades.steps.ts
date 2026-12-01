/**
 * Step definitions for the new trades of the last 24 hours from the history Worker (ADR-034)
 */
import { expect } from '@playwright/test';

import { HISTORY_NEW_TRADES_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';

const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };

/** Trade keys (`getTradeKey()`) of the dynamic mock data's trades, by result item */
const TRADE_KEYS: Readonly<Record<string, string>> = {
    'Iron Ingot': '800,64,400,World,Iron ingot,Emerald|16:1',
};

/** The latest snapshot: the current hour, unix seconds */
function currentSnapshot(): number {
    return Math.floor(Date.now() / 1000 / 3600) * 3600;
}

Given('the history Worker reports the {string} trade as new', async ({ page }, itemName: string) => {
    const key = TRADE_KEYS[itemName];
    if (key === undefined) { throw new Error(`No trade key for ${itemName}`); }
    await page.route(HISTORY_NEW_TRADES_ROUTE_PATTERN, (route) => {
        const to = currentSnapshot();
        return route.fulfill({ status: 200, headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify({ since: to - 86_400, to, keys: [key] }) });
    });
});

Given('the history Worker fails to report new trades', async ({ page }) => {
    await page.route(HISTORY_NEW_TRADES_ROUTE_PATTERN, route => route.fulfill({ status: 503, headers: CORS_HEADERS, contentType: 'application/json', body: '{"error":"History unavailable"}' }));
});

When('a day passes', async ({ page }) => {
    // Jumps the page's clock; the refresh then finds the trades that appeared during the visit expired
    await page.clock.fastForward('24:00:00');
    await page.evaluate(() => globalThis.refreshShopData());
});

Then('the {string} trade should be highlighted as new', async ({ page }, itemName: string) => {
    await expect(page.locator('.trade-row', { hasText: itemName })).toHaveClass(/\bnew-item\b/);
});

Then('the {string} trade should not be highlighted as new', async ({ page }, itemName: string) => {
    const row = page.locator('.trade-row', { hasText: itemName });
    await expect(row).toBeVisible();
    await expect(row).not.toHaveClass(/\bnew-item\b/);
});

Then('the new trades section should list {string}', async ({ page }, itemName: string) => {
    await expect(page.locator('#dashboard-sections .dashboard-new-items .dashboard-item-link')).toHaveText([itemName]);
});
