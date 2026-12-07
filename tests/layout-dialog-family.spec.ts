/**
 * The dialogs are one family (ADR-036): the list dialogs take all the
 * height there is, like Flips, and a row's own action (remove, the ★ that
 * stops watching) leads it. Measured in the browser, not in screenshots.
 */

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './helpers/global-setup';
import { setupMockRoutes, showAllTrades, VIEWPORT } from './helpers/layout-fixtures';

/** The list dialogs and how to open them with something in them */
const LIST_DIALOGS: readonly { readonly name: string; readonly selector: string; readonly open: (page: Page) => Promise<void> }[] = [
    {
        name: 'Flips',
        selector: '#flips-dialog',
        open: async (page) => { await page.locator('#open-flips').click(); },
    },
    {
        name: 'Shopping Cart',
        selector: '#cart-dialog',
        open: async (page) => {
            await page.locator('.trade-row .add-to-cart-btn').first().click();
            await page.locator('#open-cart').click();
        },
    },
    {
        name: 'Buy in bulk',
        selector: '#bulk-dialog',
        open: async (page) => {
            await page.locator('#searchWant').fill('Iron ingot');
            await page.locator('#bulk-search-want').click();
        },
    },
];

/**
 * The dialog's height as a share of the most a dialog may take (min(84dvh, 760px))
 * @param dialog - An open dialog
 * @returns 1 when it takes all of it
 */
async function heightShare(dialog: Locator): Promise<number> {
    return dialog.evaluate(element => element.getBoundingClientRect().height / Math.min(innerHeight * 0.84, 760));
}

/**
 * Where a row's leading action sits: its left edge from the row's, and whether it comes before the row's main part
 * @param row - A dialog row
 * @returns Offset in pixels and whether it leads
 */
async function leadingAction(row: Locator): Promise<{ readonly offset: number; readonly leads: boolean }> {
    return row.evaluate((element) => {
        const lead = element.querySelector(':scope > .dialog-row-lead');
        const main = element.querySelector(':scope > :is(.dialog-row-main, .favorites-item-content)');
        if (!lead || !main) { return { offset: Number.NaN, leads: false }; }
        const leadBox = lead.getBoundingClientRect();
        return { offset: leadBox.left - element.getBoundingClientRect().left, leads: element.firstElementChild === lead && leadBox.right <= main.getBoundingClientRect().left };
    });
}

test.describe('Dialog family', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await showAllTrades(page);
    });

    test('the list dialogs all take the full height, like Flips', async ({ page }) => {
        for (const { name, selector, open } of LIST_DIALOGS) {
            await open(page);
            const dialog = page.locator(selector);
            await expect(dialog).toBeVisible();
            await expect(dialog).toHaveClass(/\bapp-dialog--tall\b/);
            await expect.poll(async () => heightShare(dialog), { message: name }).toBeCloseTo(1, 2);
            await page.keyboard.press('Escape');
            await expect(dialog).toBeHidden();
        }
    });

    test('a row\'s own action leads it, in the cart as on the watchlist', async ({ page }) => {
        await page.locator('.trade-row .favorite-star').first().click();
        await page.locator('#open-watchlist').click();
        const watched = page.locator('#favorites-dialog .favorites-item:not(.favorites-item-add)').first();
        await expect(watched.locator('.remove-favorite')).toBeVisible();
        const star = await leadingAction(watched);
        await page.keyboard.press('Escape');

        await LIST_DIALOGS[1]?.open(page);
        const line = page.locator('#cart-dialog .cart-item').first();
        await expect(line.locator('.remove-btn')).toBeVisible();
        const remove = await leadingAction(line);

        expect(star.leads).toBe(true);
        expect(remove.leads).toBe(true);
        expect(Math.abs(remove.offset - star.offset)).toBeLessThanOrEqual(1);
    });
});
