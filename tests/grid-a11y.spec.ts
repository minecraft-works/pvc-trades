/**
 * Accessibility of the virtualised trade grid (ADR-007): axe is clean, the
 * ARIA grid attributes stay consistent while rows are recycled, and a row far
 * down the list can be reached from the keyboard.
 */

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';

const VIEWPORT = { width: 1280, height: 720 };
const TRADE_COUNT = 500;

/** Rows in the grid besides the trades: the column header */
const HEADER_ROWS = 1;

const SHOP_DATA = {
    data: Array.from({ length: TRADE_COUNT }, (_, index) => ({
        shopName: `Shop ${String(index)}`,
        shopOwner: 'Owner',
        location: `${String(index * 10)}.0, 69.0, ${String(index * 5)}.0`,
        world: 'world',
        recipes: [{
            resultItem: { type: 'DIAMOND', name: 'Diamond', amount: (index % 10) + 1 },
            item1: { type: 'EMERALD', name: 'Emerald', amount: ((index % 20) + 1) * 2 },
            stock: (index % 100) + 1,
        }],
    })),
};

/**
 * Violations axe finds in part of the page
 * @param page - Page
 * @param include - CSS selector of the region to check
 * @returns Rule ids and the first failing node of each
 */
async function axeViolations(page: Page, include: string): Promise<string[]> {
    const { violations } = await new AxeBuilder({ page }).include(include).analyze();
    return violations.map(violation => `${violation.id}: ${violation.nodes[0]?.html.slice(0, 200) ?? ''}`);
}

/**
 * Wait until the rows in the DOM match the scroll position (the list updates a frame after the scroll)
 * @param page - Page
 */
async function waitForRowsAtScroll(page: Page): Promise<void> {
    await expect.poll(() => page.evaluate(() => {
        const rows = [...document.querySelectorAll('#results .trade-row')];
        const first = rows.at(0)?.getBoundingClientRect();
        const last = rows.at(-1)?.getBoundingClientRect();
        return first !== undefined && last !== undefined && first.top <= 0 && last.bottom >= innerHeight;
    })).toBe(true);
}

/**
 * Wait for the row focus code, which loads when a row first gets the focus, to take the other rows out of the tab order
 * @param page - Page with a focused row
 */
async function waitForRowFocusCode(page: Page): Promise<void> {
    await expect(page.locator('#results .trade-row[tabindex="-1"]').first()).toBeAttached();
}

test.describe('Trade grid accessibility', () => {
    test.beforeEach(async ({ page }) => {
        await mockShopData(page, SHOP_DATA);
        await page.setViewportSize(VIEWPORT);
        await openApp(page);
    });

    test('the page and the grid have no axe violations', async ({ page }) => {
        expect(await axeViolations(page, '#table-container')).toEqual([]);
        expect(await axeViolations(page, 'body')).toEqual([]);
    });

    for (const [button, dialog] of [['#open-cart', '#cart-dialog'], ['#open-rates', '#rates-dialog'], ['#open-flips', '#flips-dialog'], ['#open-watchlist', '#favorites-dialog']] as const) {
        test(`the ${dialog} dialog has no axe violations`, async ({ page }) => {
            await page.locator(button).click();
            await expect(page.locator(dialog)).toBeVisible();
            expect(await axeViolations(page, dialog)).toEqual([]);
        });
    }

    test('rows are in a grid with the row count and their own index', async ({ page }) => {
        await expect(page.locator('#table-container')).toHaveAttribute('aria-rowcount', String(TRADE_COUNT + HEADER_ROWS));
        await expect(page.locator('#table-header')).toHaveAttribute('aria-rowindex', '1');
        await expect(page.locator('#table-header [role="columnheader"]').first()).toBeVisible();

        await page.evaluate(() => { window.scrollTo(0, 5000); });
        await waitForRowsAtScroll(page);

        const rows = await page.evaluate(() => [...document.querySelectorAll('#results .trade-row')].map(row => ({
            role: row.getAttribute('role'),
            index: Number(row.getAttribute('aria-rowindex')),
            cells: [...row.querySelectorAll(':scope > *')].map(cell => cell.getAttribute('role')),
        })));
        expect(rows.length).toBeLessThan(TRADE_COUNT);
        expect(rows[0]?.index, 'Rows far down keep their position in the list').toBeGreaterThan(50);
        for (const [position, row] of rows.entries()) {
            expect(row.role).toBe('row');
            expect(row.index).toBe((rows[0]?.index ?? 0) + position);
            expect(new Set(row.cells)).toEqual(new Set(['gridcell']));
        }
    });

    test('once the grid is entered only its current row is in the tab order', async ({ page }) => {
        await page.locator('#searchWant').focus();
        await page.keyboard.press('ArrowDown');
        const row = page.locator('#results .trade-row[aria-rowindex="2"]');
        await expect(row).toBeFocused();
        // The roving tab stop loads when the first row gets the focus
        await expect(page.locator('#results .trade-row[tabindex="0"]')).toHaveCount(1);
        await expect(page.locator('#results .trade-row[tabindex="-1"] button:not([tabindex="-1"])')).toHaveCount(0);

        await page.keyboard.press('Tab');
        await expect(row.locator('button:focus')).toHaveCount(1);
        await page.keyboard.press('Shift+Tab');
        await expect(row).toBeFocused();
    });

    test('the status announces the number of results after a search', async ({ page }) => {
        const status = page.locator('#results-status');
        await expect(status).toHaveAttribute('role', 'status');
        await expect(status).toHaveText('500 trades found');
        await page.fill('#searchWant', 'diamond');
        await expect(status).toHaveText('500 trades found');
        await page.fill('#searchWant', 'nothing like this');
        await expect(status).toHaveText('0 trades found');
    });

    test('keys reach a row far down and keep the focus while rows are recycled', async ({ page }) => {
        await page.locator('#searchWant').focus();
        await page.keyboard.press('ArrowDown');
        await expect(page.locator('#results .trade-row').first()).toBeFocused();
        await waitForRowFocusCode(page);

        await page.keyboard.press('End');
        const last = page.locator(`#results .trade-row[aria-rowindex="${String(TRADE_COUNT + HEADER_ROWS)}"]`);
        await expect(last).toBeFocused();
        await expect(last).toBeInViewport();

        await page.keyboard.press('PageUp');
        const focusedIndex = await page.evaluate(() => Number(document.activeElement?.getAttribute('aria-rowindex')));
        expect(focusedIndex).toBeLessThan(TRADE_COUNT + HEADER_ROWS);
        expect(focusedIndex).toBeGreaterThan(TRADE_COUNT / 2);
        await expect(page.locator('#results .trade-row:focus')).toBeInViewport();

        await page.keyboard.press('ArrowUp');
        await expect(page.locator(`#results .trade-row[aria-rowindex="${String(focusedIndex - 1)}"]`)).toBeFocused();

        await page.keyboard.press('Home');
        await expect(page.locator('#results .trade-row[aria-rowindex="2"]')).toBeFocused();
        await expect(page.locator('#results .trade-row[aria-rowindex="2"]')).toBeInViewport();
    });

    test('focus stays on a row that scrolls out of the rendered range', async ({ page }) => {
        await page.locator('#results .trade-row').first().focus();
        await waitForRowFocusCode(page);
        await page.evaluate(() => { window.scrollTo(0, 8000); });
        await waitForRowsAtScroll(page);
        await expect(page.locator('#results .trade-row:focus')).toHaveCount(1);
        await expect(page.locator('#results [tabindex="0"]').first()).toBeAttached();
    });

    test('focus stays on the same row when the rows are rendered again', async ({ page }) => {
        const row = page.locator('#results .trade-row[aria-rowindex="5"]');
        await row.focus();
        await waitForRowFocusCode(page);
        await row.evaluate((element) => { element.dataset['stale'] = ''; });
        await page.locator('#searchWant').dispatchEvent('input');
        await expect(page.locator('#results .trade-row[data-stale]')).toHaveCount(0);
        await expect(page.locator('#results .trade-row[aria-rowindex="5"]')).toBeFocused();
    });
});
