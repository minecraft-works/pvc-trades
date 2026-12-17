/**
 * Step definitions for the view tabs under the search (ADR-058): Trades, Map,
 * Map Art and Collectables show the same search each their own way
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

/** The widest a view gets: the trade table's width */
const TABLE_WIDTH = 1200;

/**
 * A view's tab
 * @param page - Page
 * @param name - Its label, e.g. "Map Art"
 * @returns Locator
 */
function tab(page: Page, name: string): Locator {
    return page.getByRole('tab', { name: new RegExp(`^${name}(\\s*\\d+)?$`, 'u') });
}

Given('the map server answers with tiles and nobody online', async ({ page }) => {
    await setupColoredTileMocks(page);
    await page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { players: [] },
    }));
});

/**
 * Record whether the page takes the next key press for itself (prevents the
 * browser's own use of it, as Alt+← for Back): a listener on the window runs
 * after the control's own
 * @param page - Page
 */
async function watchKeys(page: Page): Promise<void> {
    await page.evaluate(() => {
        const keyed = globalThis as unknown as { __keyTaken?: boolean | undefined };
        keyed.__keyTaken = undefined;
        globalThis.addEventListener('keydown', (event) => { keyed.__keyTaken = event.defaultPrevented; }, { once: true });
    });
}

When('I choose the {string} tab', async ({ page }, name: string) => {
    // An open field menu would catch the click (its backdrop only closes it)
    if (await page.locator('#searchWant-suggestions').isVisible()) { await page.keyboard.press('Escape'); }
    await expect(tab(page, name)).toBeEnabled();
    await tab(page, name).click();
});

When('I press {string} on the {string} tab', async ({ page }, key: string, name: string) => {
    // The other tabs turn on once the shop data is in (Map Art with the history updates); the keys skip those that aren't
    await expect(page.locator('#view-tab-map')).toBeEnabled();
    await expect(page.locator('#view-tab-collectables')).toBeEnabled();
    await tab(page, name).focus();
    await watchKeys(page);
    await page.keyboard.press(key);
});

When('I search the Buying field for {string}', async ({ page }, text: string) => {
    await page.locator('#searchWant').fill(text);
});

When('I type {string} in the Buying field', async ({ page }, text: string) => {
    await page.locator('#searchWant').focus();
    await page.keyboard.type(text);
});

When('I press {string} on the view\'s filter', async ({ page }, key: string) => {
    await watchKeys(page);
    await page.locator('#collectables-page .dialog-segment[aria-checked="true"]').focus();
    await page.keyboard.press(key);
});

Then('the browser gets the key, and the filter still shows {string}', async ({ page }, label: string) => {
    expect(await page.evaluate(() => (globalThis as unknown as { __keyTaken?: boolean | undefined }).__keyTaken)).toBe(false);
    await expect(page.locator('#collectables-page .dialog-segment[aria-checked="true"]')).toHaveText(label);
});

Then('the browser gets the key, and the {string} tab is still chosen', async ({ page }, name: string) => {
    expect(await page.evaluate(() => (globalThis as unknown as { __keyTaken?: boolean | undefined }).__keyTaken)).toBe(false);
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
});

When('I clear the Buying field with Escape', async ({ page }) => {
    const field = page.locator('#searchWant');
    // The first Escape may only close the field's suggestions
    await expect.poll(async () => {
        if (await field.inputValue() !== '') { await field.press('Escape'); }
        return field.inputValue();
    }).toBe('');
});

Then('the {string} tab counts {int}', async ({ page }, name: string, count: number) => {
    await expect(tab(page, name).locator('.view-tab-count')).toHaveText(String(count));
});

Then('the {string} tab has the focus', async ({ page }, name: string) => {
    await expect(tab(page, name)).toBeFocused();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
});

Then('the tabs show no counts', async ({ page }) => {
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(page.locator('.view-tab-count:not(:empty)')).toHaveCount(0);
});

Then('the Map view shows the results map in the page, under the search', async ({ page }) => {
    const map = page.locator('#map-dialog');
    await expect(map).toBeVisible();
    // In the page, not a modal: the search above it still answers
    expect(await map.evaluate(element => element.matches(':modal'))).toBe(false);
    await expect(page.locator('#table-container')).toBeHidden();
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
    const header = await page.locator('body > header').boundingBox();
    const box = await map.boundingBox();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));
    expect(box?.width ?? Infinity).toBeLessThanOrEqual(TABLE_WIDTH);
    await expect(page.locator('#close-map')).toBeHidden();
});

Then('the address names the view {string} and keeps the search', async ({ page }, hash: string) => {
    await expect(page).toHaveURL(new RegExp(`\\?buy=[^#]+${hash}$`, 'u'));
});

Then('the Map view shows {int} shop', async ({ page }, count: number) => {
    // It draws again a moment after the typing stops
    await expect(page.locator('#map-title')).toHaveText(new RegExp(`: ${String(count)} shops?$`, 'u'));
});

When('I go back in the browser', async ({ page }) => {
    await page.goBack();
});

Then('the trades show in the table', async ({ page }) => {
    await expect(page.locator('#table-container')).toBeVisible();
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(tab(page, 'Trades')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#map-dialog:visible, #map-art-page:visible, #collectables-page:visible')).toHaveCount(0);
    await expect(page).not.toHaveURL(/#/u);
});

Then('the tabs fit the width, each at least {int} pixels tall', async ({ page }, height: number) => {
    await expect(tab(page, 'Collectables')).toBeEnabled();
    const width = page.viewportSize()?.width ?? 0;
    const boxes = await page.locator('.view-tab').evaluateAll(elements => elements.map((element) => {
        const { right, height: tall } = element.getBoundingClientRect();
        return { right, tall };
    }));
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.tall).toBeGreaterThanOrEqual(height);
    }
});

When('I tap the {string} tab', async ({ page }, name: string) => {
    await expect(tab(page, name)).toBeEnabled();
    await tab(page, name).tap();
});
