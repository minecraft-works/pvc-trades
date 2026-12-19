/**
 * Step definitions for Back (back.feature): what the other features' steps
 * don't say yet
 */
import { expect } from '@playwright/test';

import { Then, When } from './fixtures';

When('I list the trades of the shop on the map', async ({ page }) => {
    await page.locator('#map-shop-info .map-shop-trades-btn').click();
});

Then('a shop filter is on', async ({ page }) => {
    await expect(page.locator('#scope-pills [data-pill="shop"]')).toBeVisible();
});

Then('the Collectables view shows', async ({ page }) => {
    await expect(page.locator('#collectables-page')).toBeVisible();
    await expect(page.locator('#view-tab-collectables')).toHaveAttribute('aria-selected', 'true');
});