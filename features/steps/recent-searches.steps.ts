/**
 * Step definitions for the recent searches at the top of the search field menus
 */
import { expect } from '@playwright/test';

import { Then, When } from './fixtures';

const BUYING_MENU = '#searchWant-suggestions';
const RECENT_OPTION = `${BUYING_MENU} .search-suggestion-recent`;

When('I open the Buying menu', async ({ page }) => {
    await page.locator('#searchWant').click();
    await expect(page.locator(BUYING_MENU)).toBeVisible();
});

When('I empty the want field', async ({ page }) => {
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await page.locator('#searchWant').fill('');
});

When('I add the first trade to the cart', async ({ page }) => {
    await page.locator('.trade-row:not(.no-results) .add-to-cart-btn').first().click();
    await expect(page.locator('#cart-badge')).toHaveText('1');
});

When('I choose the recent search {string}', async ({ page }, label: string) => {
    await page.locator(RECENT_OPTION, { hasText: label }).click();
});

When('I forget the recent search {string}', async ({ page }, label: string) => {
    await page.locator(RECENT_OPTION, { hasText: label }).locator('.suggestion-forget').click();
});

Then('the Buying menu should list the recent searches {string}', async ({ page }, labels: string) => {
    const section = page.locator(`${BUYING_MENU} [data-section="recent"]`);
    await expect(section.locator('.search-suggestion-heading')).toHaveText('Recent');
    await expect(section.getByRole('option')).toHaveCount(labels.split(', ').length);
    await expect(section.locator('.suggestion-label')).toHaveText(labels.split(', '));
});

Then('the Buying menu should show no recent searches', async ({ page }) => {
    await page.locator('#searchWant').click();
    await expect(page.locator(`${BUYING_MENU} [data-section="filters"]`)).toBeVisible();
    await expect(page.locator(`${BUYING_MENU} [data-section="recent"]`)).toHaveCount(0);
});

Then('the recent search {string} should be highlighted', async ({ page }, label: string) => {
    const option = page.locator(RECENT_OPTION, { hasText: label });
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#searchWant')).toHaveAttribute('aria-activedescendant', await option.getAttribute('id') ?? '');
});
