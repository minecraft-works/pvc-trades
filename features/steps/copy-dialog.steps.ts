/**
 * Step definitions for copying when the browser refuses the clipboard: the
 * copy dialog (src/dialogs/copy-dialog.ts) shows the text selected, to copy
 * by hand, whatever copied it (a share link, the route, the row menu)
 */
import { expect, type Page } from '@playwright/test';

import { decodeShare } from '../../src/cart/share-codec';
import { buildWatchlistFragment, WATCHLIST_FRAGMENT_PREFIX } from '../../src/favorites/watchlist-link';
import { Given, Then, When } from './fixtures';

const DIALOG = '#copy-dialog';
const FIELD = `${DIALOG} .copy-dialog-text`;
const CART_FRAGMENT = '#cart=';

/** Runs in the page: no system share sheet, and a clipboard that refuses every text */
function refuseClipboard(): void {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    // A page that is not secure has no clipboard at all: that fails the same way
    if ('clipboard' in navigator) {
        Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')), configurable: true });
    }
}

/**
 * The text the copy dialog shows, once it shows it selected in its focused field
 * @param page - The browser
 * @returns The field's text
 */
async function shownSelected(page: Page): Promise<string> {
    const field = page.locator(FIELD);
    await expect(field).toBeVisible();
    await expect(field).toBeFocused();
    await expect.poll(() => field.evaluate((element: HTMLTextAreaElement) =>
        element.selectionStart === 0 && element.selectionEnd === element.value.length), { message: 'the whole text selected' }).toBe(true);
    return field.inputValue();
}

/**
 * The page's own address, without query or fragment: what a share link starts with
 * @param page - The browser
 * @returns The address
 */
function pageBase(page: Page): Promise<string> {
    return page.evaluate(() => `${globalThis.location.origin}${globalThis.location.pathname}`);
}

// ============================================================================
// GIVEN / WHEN Steps
// ============================================================================

Given('the browser refuses to copy', async ({ page }) => {
    // On this page and on pages opened later
    await page.addInitScript(refuseClipboard);
    await page.evaluate(refuseClipboard);
});

When('the browser lets the page copy again', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => { Reflect.deleteProperty(navigator.clipboard, 'writeText'); });
});

When('I choose Copy in the copy dialog', async ({ page }) => {
    await page.locator(DIALOG).getByRole('button', { name: 'Copy', exact: true }).click();
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('the copy dialog should show {string}, selected', async ({ page }, text: string) => {
    expect(await shownSelected(page)).toBe(text);
});

Then('the copy dialog should show the coordinates of the first trade, selected', async ({ page }) => {
    const row = page.locator('.trade-row:not(.no-results)').first();
    const [x, y, z] = await row.evaluate(element => [element.dataset['x'], element.dataset['y'], element.dataset['z']]);
    expect(await shownSelected(page)).toBe(`${x} ${y} ${z}`);
});

Then('the copy dialog should show the link to my watchlist, selected', async ({ page }) => {
    const names = await page.evaluate(() => globalThis.__favoritesStore.getAll().map(item => item.itemName));
    const fragment = buildWatchlistFragment(names);
    if (fragment === undefined) { throw new Error(`No watchlist link for ${names.join(', ')}`); }
    expect(await shownSelected(page)).toBe(`${await pageBase(page)}${WATCHLIST_FRAGMENT_PREFIX}${fragment}`);
});

Then('the copy dialog should show a link to a cart of {int} trade(s), selected', async ({ page }, count: number) => {
    const link = await shownSelected(page);
    expect(link.startsWith(`${await pageBase(page)}${CART_FRAGMENT}`)).toBe(true);
    const payload = await decodeShare(link.slice(link.indexOf(CART_FRAGMENT) + CART_FRAGMENT.length));
    expect(payload?.i).toHaveLength(count);
});

Then('the copy dialog should be closed', async ({ page }) => {
    await expect(page.locator(DIALOG)).toBeHidden();
});

Then('the clipboard should hold what the copy dialog showed', async ({ page }) => {
    const shown = await page.locator(FIELD).inputValue();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(shown);
});

Then('the cart\'s Share button should have the focus', async ({ page }) => {
    await expect(page.locator('#cart-dialog')).toBeVisible();
    await expect(page.locator('#share-cart')).toBeFocused();
});

Then('the first trade should have the focus', async ({ page }) => {
    await expect(page.locator('.trade-row:not(.no-results)').first()).toBeFocused();
});

Then('the route\'s {string} copy button should have the focus', async ({ page }, caption: string) => {
    await expect(page.locator('#cart-dialog')).toBeVisible();
    await expect(page.locator('.route-copy').getByRole('button', { name: caption })).toBeFocused();
});
