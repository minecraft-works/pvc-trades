/**
 * Step definitions for the exchange rates dialog, a calculator (ADR-019)
 */
import { expect, type Locator, type Page } from '@playwright/test';
import type { DataTable } from 'playwright-bdd';

import { Given, Then, When } from './fixtures';
import { openWithShops, resetShops, shops } from './helpers/market';

/** A server coin: a named, enchanted end crystal, as on the server */
const BB_COIN = { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, enchant: { 'minecraft:loyalty': 10 } } as const;

/**
 * The row of a currency, by the name it shows
 * @param page - Page
 * @param currency - Display name
 * @returns Row button
 */
const rowOf = (page: Page, currency: string): Locator =>
    page.locator('.calc-row').filter({ has: page.locator('.calc-name').getByText(currency, { exact: true }) });

/**
 * Every row's name and value, as shown
 * @param page - Page
 * @returns Name and value of each row, in order
 */
async function readRates(page: Page): Promise<string[][]> {
    return page.locator('.calc-row').evaluateAll(rows => rows.map(row =>
        ['.calc-name', '.calc-value'].map(selector => (row.querySelector(selector)?.textContent ?? '').replaceAll(/\s+/g, ' ').trim())));
}

/**
 * Netherite ingot 144 / 72 Diamond, Diamond 150 / 144 Emerald, and Bb coins
 * that pay for five goods and that shops only take: two sell a diamond for 8
 */
Given('shops trade netherite, diamonds, emeralds and Bb coins with each other', async ({ page }) => {
    resetShops();
    await openWithShops(page, {
        data: [
            ...shops(3, [1, 'NETHERITE_INGOT'], [16, 'DIAMOND_BLOCK']),
            ...shops(3, [8, 'DIAMOND_BLOCK'], [1, 'NETHERITE_INGOT']),
            ...shops(3, [1, 'DIAMOND'], [150, 'EMERALD']),
            ...shops(3, [144, 'EMERALD'], [1, 'DIAMOND']),
            ...['STONE', 'SAND', 'GRAVEL', 'DIRT', 'GLASS'].flatMap(type => shops(1, [64, type], BB_COIN)),
            ...shops(2, [1, 'DIAMOND'], { ...BB_COIN, amount: 8 }),
        ],
    });
});

When('I open the exchange rates dialog', async ({ page }) => {
    await page.locator('#open-rates').click();
    await expect(page.locator('.calc-rows').first()).toBeVisible();
});

Then('the calculator asks what {int} {string} is worth when {string}', async ({ page }, amount: number, source: string, side: string) => {
    await expect(page.locator('#rates-amount')).toHaveValue(String(amount));
    await expect(page.locator('#rates-source option:checked')).toHaveText(source);
    await expect(page.locator('#rates-dialog .dialog-segment[aria-checked="true"]')).toHaveText(side);
});

Then('the side is explained as {string}', async ({ page }, hint: string) => {
    await expect(page.locator('#rates-side-hint')).toHaveText(hint);
    await expect(page.getByRole('radiogroup', { name: 'Prices' })).toHaveAccessibleDescription(hint);
});

When('I choose {string}', async ({ page }, side: string) => {
    await page.getByRole('radio', { name: side }).click();
});

When('I type the amount {int}', async ({ page }, amount: number) => {
    await page.locator('#rates-amount').fill(String(amount));
});

Then('typing the amounts {string} never changes a rate row\'s height', async ({ page }, amounts: string) => {
    const heights = (): Promise<number[]> => page.locator('.calc-row').evaluateAll(rows => rows.map(row => row.getBoundingClientRect().height));
    const first = await heights();
    for (const text of amounts.split(',')) {
        const amount = text.trim();
        await page.locator('#rates-amount').fill(amount);
        await expect(page.locator('#rates-announce')).toContainText(`${amount} Diamond`);
        expect({ amount, heights: await heights() }).toEqual({ amount, heights: first });
    }
});

When('I tap {string}', async ({ page }, currency: string) => {
    await rowOf(page, currency).click();
});

Then('the rates read:', async ({ page }, table: DataTable) => {
    const expected = table.hashes().map(row => [row['Currency'], row['Worth']]);
    await expect.poll(async () => readRates(page)).toEqual(expected);
});

Then('{string} is listed apart, under the core currencies', async ({ page }, currency: string) => {
    await expect(page.locator('.calc-other .calc-name').first()).toHaveText(currency);
});

Then('{string} is muted, as no shop pays it', async ({ page }, currency: string) => {
    await expect(rowOf(page, currency)).toHaveAttribute('data-kind', 'none');
    await expect(page.locator('.calc-other .calc-row').last()).toHaveAttribute('data-kind', 'none');
});

Then('a screen reader hears the rates {string}', async ({ page }, text: string) => {
    await expect(page.locator('#rates-announce[aria-live="polite"]')).toHaveText(text);
});

Then('{string} reads {string}, explained as {string}', async ({ page }, currency: string, value: string, title: string) => {
    const cell = rowOf(page, currency).locator('.calc-value');
    await expect(cell).toHaveText(value);
    await expect(cell).toHaveAttribute('title', title);
});

Then('{string} reads {string}', async ({ page }, currency: string, value: string) => {
    await expect(rowOf(page, currency).locator('.calc-value')).toHaveText(value);
});

Then('the value in {string} is an estimate through {string}', async ({ page }, currency: string, via: string) => {
    const cell = rowOf(page, currency).locator('.calc-value');
    await expect(cell).toHaveText(/^≈/);
    await expect(cell).toHaveAttribute('title', new RegExp(`goes through ${via}$`));
    await expect(cell).toHaveCSS('font-style', 'italic');
});

When('I view the dialog on a phone {int} pixels wide', async ({ page }, width: number) => {
    await page.setViewportSize({ width, height: 844 });
});

Then('nothing in the exchange rates dialog scrolls sideways', async ({ page }) => {
    const panel = page.locator('#rates-body');
    await expect.poll(async () => panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    const clipped = await page.locator('.calc-value').evaluateAll(cells => cells.filter(cell => cell.scrollWidth > cell.clientWidth).length);
    expect(clipped).toBe(0);
});

Then('the amount opens the number keypad', async ({ page }) => {
    await expect(page.locator('#rates-amount')).toHaveAttribute('inputmode', 'decimal');
});
