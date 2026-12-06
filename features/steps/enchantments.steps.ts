/**
 * Search by enchantment steps: the enchantment badge in the item cell
 */
import { expect } from '@playwright/test';

import { Then } from './fixtures';

const ENCHANTS_SELECTOR = '.trade-row .result-name .item-enchants';

Then('the {string} trade should show the enchantments {string}', async ({ page }, name: string, badge: string) => {
    const row = page.locator('.trade-row').filter({ has: page.locator('.result-name .name-text', { hasText: name }) });
    await expect(row.locator('.item-enchants').first()).toHaveText(badge);
});

Then('{string} should be marked in its enchantments', async ({ page }, marked: string) => {
    await expect(page.locator(`${ENCHANTS_SELECTOR} mark`).first()).toHaveText(marked);
});

Then('its enchantments tooltip should be {string}', async ({ page }, title: string) => {
    await expect(page.locator(ENCHANTS_SELECTOR).first()).toHaveAttribute('title', title);
});

Then('the details should list the enchantments {string} and {string}', async ({ page }, first: string, second: string) => {
    await expect(page.locator('.trade-detail-enchant')).toHaveText([first, second]);
});
