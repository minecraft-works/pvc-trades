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

Then('the dialog title should be {string} with {string}', async ({ page }, title: string, subtitle: string) => {
    const heading = page.locator('#trade-details-title');
    await expect(heading.locator('.dialog-subtitle')).toHaveText(subtitle);
    await expect(heading).toHaveText(`${title}${subtitle}`);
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

When('I open the details of the shulker box trade', async ({ page }) => {
    // Its rows show the box's main content (Diamond); the only other row with item details sells a sword
    const row = page.locator(SELECTOR_TRADE_ROW)
        .filter({ has: page.locator('.result-name .info-icon') })
        .filter({ hasNotText: /sword/i });
    await row.first().locator('.result-name .info-icon').click();
    await expect(page.locator(SELECTOR_TRADE_DETAILS_DIALOG)).toBeVisible();
});

Then('the details should say it contains {string}', async ({ page }, contents: string) => {
    await expect(page.locator(`${SELECTOR_TRADE_DETAILS_DIALOG} .trade-detail-contents`)).toHaveText(`Contains ${contents}`);
});

Then('each content should link to its Minecraft Wiki page', async ({ page }) => {
    const links = page.locator(`${SELECTOR_TRADE_DETAILS_DIALOG} .trade-detail-contents a`);
    await expect(links).toHaveText(['Diamond', 'Emerald']);
    await expect(links.first()).toHaveAttribute('href', /^https:\/\/minecraft\.wiki\/w\/Special:Search\?search=diamond&/);
    await expect(links.first()).toHaveAttribute('target', '_blank');
});

Then('the details should not repeat the contents as lore lines', async ({ page }) => {
    await expect(page.locator(`${SELECTOR_TRADE_DETAILS_DIALOG} .trade-detail-lore`)).toHaveCount(0);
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
