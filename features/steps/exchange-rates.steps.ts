/**
 * Step definitions for the Rates tab of the exchange rates dialog (ADR-019)
 */
import { expect, type Page } from '@playwright/test';
import type { DataTable } from 'playwright-bdd';

import { Given, Then, When } from './fixtures';
import { openWithShops, resetShops, shops } from './helpers/market';

/** A server coin: a named, enchanted end crystal, as on the server */
const BB_COIN = { type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, enchant: { 'minecraft:loyalty': 10 } } as const;

const rows = (page: Page) => page.locator('.rates-table tbody tr');

/**
 * The text of every cell of the table's rows
 * @param page - Page
 * @returns Name, Buy and Sell of each row
 */
async function readRates(page: Page): Promise<string[][]> {
    const texts = await rows(page).evaluateAll(trs => trs.map(tr => [...tr.children].map(cell => cell.textContent)));
    return texts.map(cells => cells.map(text => text.trim()));
}

/**
 * The converter's result on one line
 * @param page - Page
 * @returns Its text
 */
async function readConversion(page: Page): Promise<string> {
    const text = await page.locator('#converter-result').innerText();
    return text.replaceAll(/\s+/g, ' ').trim();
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
    await page.locator('#open-matrix').click();
    await expect(page.locator('.rates-table')).toBeVisible();
});

When('I show the rates in {string}', async ({ page }, unit: string) => {
    await page.locator('.rates-unit', { hasText: new RegExp(`^${unit}$`) }).click();
});

Then('the rates are in {string}', async ({ page }, unit: string) => {
    await expect(page.locator('.rates-unit[aria-checked="true"]')).toHaveText(unit);
    await expect(page.locator('.rates-table caption')).toHaveText(`Price of 1 of each currency in ${unit}`);
});

Then('the rates read:', async ({ page }, table: DataTable) => {
    const expected = table.hashes().map(row => [row['Currency'], row['Buy'], row['Sell']]);
    await expect.poll(async () => readRates(page)).toEqual(expected);
});

Then('{string} is listed apart, under the core currencies', async ({ page }, currency: string) => {
    await expect(page.locator('.rates-other tr').first().locator('th')).toHaveText(currency);
});

Then('the {string} column explains {string}', async ({ page }, column: string, text: string) => {
    await expect(page.locator('.rates-table thead th', { hasText: column })).toHaveAttribute('title', text);
});

Then('the rate of {string} is an estimate through {string}', async ({ page }, currency: string, via: string) => {
    const row = rows(page).filter({ has: page.locator('th', { hasText: currency }) });
    await expect(row).toHaveAttribute('data-estimate', '');
    await expect(row.locator('td').last()).toHaveAttribute('title', new RegExp(`goes through ${via}$`));
    await expect(row.locator('td').last()).toHaveCSS('font-style', 'italic');
});

Then('the converter reads {string}', async ({ page }, text: string) => {
    await expect.poll(async () => readConversion(page)).toBe(text);
});

When('I convert {int} of them', async ({ page }, amount: number) => {
    await page.locator('#converter-from-amount').fill(String(amount));
});

When('I swap the converter\'s currencies', async ({ page }) => {
    await page.locator('#converter-swap').click();
});

When('I view the dialog on a phone {int} pixels wide', async ({ page }, width: number) => {
    await page.setViewportSize({ width, height: 844 });
});

Then('nothing in the Rates tab scrolls sideways', async ({ page }) => {
    const panel = page.locator('#matrix-rates');
    await expect.poll(async () => panel.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    const overflowing = await page.locator('.rates-table tbody td').evaluateAll(cells => cells.filter(cell => cell.scrollWidth > cell.clientWidth).length);
    expect(overflowing).toBe(0);
});

Then('the converter\'s controls are at least {int} pixels tall', async ({ page }, height: number) => {
    for (const control of await page.locator('.converter-line > *').all()) {
        const box = await control.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(height);
    }
    await expect(page.locator('#converter-from-amount')).toHaveAttribute('inputmode', 'decimal');
});
