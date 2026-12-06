/**
 * Step definitions for Trade Details Popover feature
 */
import { expect } from '@playwright/test';

import { Then,When } from './fixtures';

const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_TRADE_DETAILS_DIALOG = '#trade-details-dialog';
const SELECTOR_MAP_DIALOG = '#map-dialog';

When('I click on the result name of a trade', async ({ page }) => {
    // Click on the info icon in result-name (items with lore or enchants have an info icon)
    const resultInfoIcon = page.locator(`${SELECTOR_TRADE_ROW} .result-name .info-icon`).first();
    await resultInfoIcon.click();
});

When('I click on the cost name of a trade', async ({ page }) => {
    // Click on the info icon in cost-name (items with lore or enchants have an info icon)
    const costInfoIcon = page.locator(`${SELECTOR_TRADE_ROW} .cost-name .info-icon`).first();
    await costInfoIcon.click();
});

Then('the trade details dialog should be visible', async ({ page }) => {
    await expect(page.locator(SELECTOR_TRADE_DETAILS_DIALOG)).toBeVisible({ timeout: 5000 });
});

Then('the trade details dialog should be hidden', async ({ page }) => {
    await expect(page.locator(SELECTOR_TRADE_DETAILS_DIALOG)).not.toBeVisible();
});

Then('the dialog title should be {string}', async ({ page }, title: string) => {
    await expect(page.locator('#trade-details-title')).toHaveText(title);
});

Then('I should see the result item name', async ({ page }) => {
    const nameElement = page.locator(`${SELECTOR_TRADE_DETAILS_DIALOG} .trade-detail-name`);
    await expect(nameElement.first()).toBeVisible();
    const text = await nameElement.first().textContent();
    expect(text?.length).toBeGreaterThan(0);
});

Then('I should see the cost item name', async ({ page }) => {
    const nameElement = page.locator(`${SELECTOR_TRADE_DETAILS_DIALOG} .trade-detail-name`);
    await expect(nameElement.first()).toBeVisible();
});

When('I click the close button on trade details', async ({ page }) => {
    await page.locator('#close-trade-details').click();
});

When('I click outside the trade details dialog', async ({ page }) => {
    // The dialog's code loads on demand: wait for it to open, or the click lands before it exists
    const dialog = page.locator(SELECTOR_TRADE_DETAILS_DIALOG);
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    if (!box) { throw new Error('The trade details dialog has no bounding box'); }
    // Click the backdrop, above the dialog
    await page.mouse.click(box.x - 50, box.y - 50);
});

Then('the map dialog should be visible', async ({ page }) => {
    await expect(page.locator(SELECTOR_MAP_DIALOG)).toBeVisible({ timeout: 5000 });
});
