/**
 * Step definitions for the search features' touch, keyboard and error
 * scenarios: the Buying menu by keyboard (arrows, Enter) and by finger (taps
 * and the bar under the menu), rows long-pressed and tapped, the item
 * details, recent searches and hidden shops saved broken, and the live map
 * out of reach for Nearby.
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { STORAGE_KEYS } from '../../src/constants/storage-keys';
import { PLAYERS_ROUTE_PATTERN, PLAYERS_STREAM_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { openWithShops, resetShops, shop, shops } from './helpers/market';

const WANT = '#searchWant';
const WANT_MENU = '#searchWant-suggestions';
const MENU_ROWS = `${WANT_MENU} :is(.search-suggestion-action, .search-suggestion-submenu, .search-suggestion-toggle)`;
const HIGHLIGHTED = `${WANT_MENU} [role="option"][aria-selected="true"]`;
const DONE_BAR = '.search-menu-done';
const ROW = '.trade-row:not(.no-results)';
const ROW_MENU = '.context-menu';
const DETAILS_BUTTON = '.result-name .info-icon';
const RECENT_OPTION = `${WANT_MENU} .search-suggestion-recent`;

/** More rows than any menu of the mock data lists: the arrows never need more presses */
const MAX_MENU_ROWS = 40;

/** Tab presses it takes at most to cross a trade row's controls */
const MAX_ROW_CONTROLS = 10;

/**
 * The row whose result is the named item
 * @param page - Page
 * @param name - Item name as the table shows it
 * @returns Its row
 */
function rowOf(page: Page, name: string): Locator {
    return page.locator(ROW).filter({ has: page.locator('.result-name .name-text', { hasText: name }) }).first();
}

/**
 * Press a finger on an element and lift it after the long press took: the
 * browser's own pointer events, then the click a real lift ends with
 * @param element - What is long-pressed
 * @param opened - What the long press opens, awaited before the finger lifts
 */
async function longPress(element: Locator, opened: Locator): Promise<void> {
    const box = await element.boundingBox();
    if (!box) { throw new Error('Nothing to long-press'); }
    const point = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    const touch = { ...point, pointerType: 'touch', pointerId: 9, isPrimary: true, bubbles: true };
    await element.dispatchEvent('pointerdown', touch);
    await expect(opened).toBeVisible();
    await element.dispatchEvent('pointerup', touch);
    await element.dispatchEvent('click', point);
}

// ============================================================================
// Links
// ============================================================================

Given('a link to {string} is opened with mock shop data', async ({ page }, query: string) => {
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);
    await page.goto(`./${query}`);
    // What it finds: trades, or the message that there are none
    await expect(page.locator('#results').locator('.trade-row, .no-results').first()).toBeVisible();
});

// ============================================================================
// The Buying menu by keyboard
// ============================================================================

When('I open the Buying menu with the keyboard', async ({ page }) => {
    // "/" goes to the Buying field from anywhere; Alt+↓ opens its menu, once its code is in
    if (!await page.locator(WANT).evaluate(field => field === document.activeElement)) { await page.keyboard.press('/'); }
    await expect(page.locator(WANT)).toBeFocused();
    await expect(async () => {
        await page.keyboard.press('Alt+ArrowDown');
        await expect(page.locator(WANT)).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
    }).toPass();
});

When('I arrow down to {string} in the Buying menu', async ({ page }, label: string) => {
    const highlighted = page.locator(`${HIGHLIGHTED} .suggestion-label`);
    for (let press = 0; press < MAX_MENU_ROWS; press++) {
        await page.keyboard.press('ArrowDown');
        await expect(highlighted).toHaveCount(1);
        const text = await highlighted.innerText();
        if (text.startsWith(label)) { return; }
    }
    throw new Error(`The arrows never reached "${label}" in the Buying menu`);
});

Then('the Buying menu should be closed', async ({ page }) => {
    await expect(page.locator(WANT)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(WANT_MENU)).toBeHidden();
});

// ============================================================================
// The Buying menu by finger
// ============================================================================

When('I tap {string} in the Buying menu', async ({ page }, label: string) => {
    const row = page.locator(MENU_ROWS).filter({ has: page.locator('.suggestion-label', { hasText: label }) }).first();
    await expect(row).toBeVisible();
    await row.tap();
});

Then('the bar under the menu should read {string}', async ({ page }, text: string) => {
    await expect(page.locator(DONE_BAR)).toHaveText(text);
});

When('I tap the bar under the menu', async ({ page }) => {
    await page.locator(DONE_BAR).tap();
    await expect(page.locator(WANT_MENU)).toBeHidden();
});

// ============================================================================
// Rows and their menu by finger
// ============================================================================

When('I long-press the {string} trade', async ({ page }, name: string) => {
    await longPress(rowOf(page, name), page.locator(ROW_MENU));
});

When('I tap {string} in the row menu', async ({ page }, label: string) => {
    await page.locator(ROW_MENU).getByRole('menuitem', { name: label }).tap();
});

When('I tap {string} in the message', async ({ page }, label: string) => {
    await page.locator('#toast-region .toast').getByRole('button', { name: label, exact: true }).tap();
});

When('I tap the want field clear button', async ({ page }) => {
    await page.locator('#clear-search-want').tap();
});

When('I tap the {string} column header', async ({ page }, columnId: string) => {
    await page.locator(`#table-header [data-col="${columnId}"]`).tap();
});

// ============================================================================
// Item details
// ============================================================================

When('I tap the View details button of the {string} trade', async ({ page }, name: string) => {
    await rowOf(page, name).locator(DETAILS_BUTTON).tap();
});

When('I tap the View details button of the shulker box trade', async ({ page }) => {
    // Its row shows the box's main content (Diamond); the only other row with item details sells a sword
    const row = page.locator(ROW).filter({ has: page.locator(DETAILS_BUTTON) }).filter({ hasNotText: /sword/i });
    await expect(row).toHaveCount(1);
    await row.locator(DETAILS_BUTTON).tap();
});

When('I tap the price arrow of the {string} trade', async ({ page }, name: string) => {
    await rowOf(page, name).locator('.result-name .trend-icon').tap();
});

When('I tab to the View details button of the focused trade', async ({ page }) => {
    const row = page.locator(`${ROW}:focus-within`);
    await expect(row).toHaveCount(1);
    const button = row.locator(DETAILS_BUTTON);
    for (let press = 0; press < MAX_ROW_CONTROLS; press++) {
        await page.keyboard.press('Tab');
        if (await button.evaluate(element => element === document.activeElement)) { return; }
    }
    throw new Error('Tab never reached the row\'s View details button');
});

Then('the View details button of the {string} trade should have the focus', async ({ page }, name: string) => {
    await expect(rowOf(page, name).locator(DETAILS_BUTTON)).toBeFocused();
});

Then('the close button of the item details should be at least {int} pixels tall', async ({ page }, pixels: number) => {
    const box = await page.locator('#close-trade-details').boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(pixels);
});

When('I tap the close button of the item details', async ({ page }) => {
    await page.locator('#close-trade-details').tap();
});

When('I click the View details button of the {string} trade', async ({ page }, name: string) => {
    await rowOf(page, name).locator(DETAILS_BUTTON).click();
});

Then('the status line should say {string}', async ({ page }, text: string) => {
    await expect(page.locator('#data-freshness')).toHaveText(text);
});

// ============================================================================
// Recent searches
// ============================================================================

Given('the recent searches {string} and {string} were kept on an earlier visit', async ({ page }, newer: string, older: string) => {
    await page.addInitScript(([key, value]) => {
        if (localStorage.getItem(key) === null) { localStorage.setItem(key, value); }
    }, [STORAGE_KEYS.RECENT_SEARCHES, JSON.stringify([{ query: `buy=${newer}`, at: 2 }, { query: `buy=${older}`, at: 1 }])] as const);
});

Given('the recent searches were saved as {string} on an earlier visit', async ({ page }, saved: string) => {
    await page.addInitScript(([key, value]) => {
        if (localStorage.getItem(key) === null) { localStorage.setItem(key, value); }
    }, [STORAGE_KEYS.RECENT_SEARCHES, saved] as const);
});

When('I tap the Forget button of the recent search {string}', async ({ page }, label: string) => {
    await page.locator(RECENT_OPTION, { hasText: label }).locator('.suggestion-forget').tap();
});

When('I tap the recent search {string}', async ({ page }, label: string) => {
    await page.locator(RECENT_OPTION, { hasText: label }).locator('.suggestion-label').tap();
});

// ============================================================================
// Hidden shops
// ============================================================================

When('the hidden shops are saved as {string}', async ({ page }, saved: string) => {
    await page.evaluate(([key, value]) => { localStorage.setItem(key, value); }, [STORAGE_KEYS.HIDDEN_SHOPS, saved] as const);
    expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEYS.HIDDEN_SHOPS)).toBe(saved);
});

// ============================================================================
// Deal % across currencies
// ============================================================================

Given('no shop trades diamonds for emeralds', async ({ page }) => {
    // The carrot market of deal-across-currencies.feature without its exchange shops
    resetShops();
    const market = {
        data: [
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'EMERALD_BLOCK']),
            ...shops(3, [16, 'GOLDEN_CARROT'], [1, 'DIAMOND']),
            shop([64, 'GOLDEN_CARROT'], [1, 'DIAMOND']),
        ],
    };
    expect(market.data.some(entry => JSON.stringify(entry).includes('"EMERALD"'))).toBe(false);
    await openWithShops(page, market);
});

// ============================================================================
// Nearby
// ============================================================================

Given('the live map cannot be reached', async ({ page }) => {
    const unavailable = { status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'Service unavailable' };
    await page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill(unavailable));
    await page.route(PLAYERS_STREAM_ROUTE_PATTERN, route => route.fulfill(unavailable));
});
