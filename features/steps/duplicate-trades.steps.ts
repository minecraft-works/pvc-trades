/**
 * Step definitions for trades a shop lists more than once (ADR-045)
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { Given, Then } from './fixtures';
import { openWithShops } from './helpers/market';

/**
 * One shop with the given trades
 * @param recipes - Trades in the feed's shape
 * @returns Shop data
 */
const enchantShop = (recipes: readonly Record<string, unknown>[]): { data: Record<string, unknown>[] } => ({
    data: [{ shopName: 'enchant', shopOwner: 'xNightyy', location: '300.0, 64.0, 0.0', world: 'World', recipes }],
});

/**
 * The rows whose result is the named item
 * @param page - Page
 * @param name - Item name as the table shows it
 * @returns Rows
 */
const rowsOf = (page: Page, name: string): Locator =>
    page.locator('.trade-row').filter({ has: page.locator('.result-name .name-text', { hasText: name }) });

Given('the shop "enchant" lists "1 Elytra with Mending and Unbreaking III for 7 Diamond blocks" twice, with stock 1 and 2', async ({ page }) => {
    const elytra = {
        resultItem: { type: 'ELYTRA', name: '', amount: 1, enchant: { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 } },
        item1: { type: 'DIAMOND_BLOCK', name: '', amount: 7 },
    };
    await openWithShops(page, enchantShop([{ ...elytra, stock: 1 }, { ...elytra, stock: 2 }]));
});

Given('the shop "enchant" lists two enchanted books without enchantments for 5 Diamonds each', async ({ page }) => {
    const book = { resultItem: { type: 'ENCHANTED_BOOK', name: '', amount: 1 }, item1: { type: 'DIAMOND', name: '', amount: 5 }, stock: 1 };
    await openWithShops(page, enchantShop([book, book]));
});

Then('{int} row(s) of {string} is/are listed', async ({ page }, count: number, name: string) => {
    await expect(rowsOf(page, name)).toHaveCount(count);
});

Then('the stock of the {string} row is {int}', async ({ page }, name: string, stock: number) => {
    await expect(rowsOf(page, name).locator('.col.stock')).toHaveText(String(stock));
});
