/**
 * Step definitions for the right-click menus of the cart and watchlist buttons
 * and for opening a shared watchlist link
 */
import { expect, type Page } from '@playwright/test';

import { Given, Then, When } from './fixtures';

const MENU = '.context-menu';
const FRAGMENT = '#watch=';
const TRADE_ROW = '.trade-row';

/**
 * The link the clipboard holds
 * @param page
 */
async function clipboardLink(page: Page): Promise<string> {
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(FRAGMENT);
    return page.evaluate(() => navigator.clipboard.readText());
}

/**
 * Open the app anew with a watchlist fragment, as when following a link from a chat
 * @param page
 * @param text
 */
async function openWatchlistFragment(page: Page, text: string): Promise<void> {
    await page.goto('about:blank');
    await page.goto(`./${FRAGMENT}${text}`);
    await expect(page.locator(TRADE_ROW).first()).toBeVisible();
}

/** Runs in the page: without a system share sheet a link goes to the clipboard */
function withoutShareSheet(): void {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
}

Given('the browser can use the clipboard', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    // On this page and on pages opened later
    await page.addInitScript(withoutShareSheet);
    await page.evaluate(withoutShareSheet);
});

When('I right-click the cart button', async ({ page }) => {
    await page.locator('#open-cart').click({ button: 'right' });
    await expect(page.locator(MENU)).toBeVisible();
});

When('I long-press the cart button', async ({ page }) => {
    const button = page.locator('#open-cart');
    const box = await button.boundingBox();
    if (!box) { throw new Error('The cart button has no box'); }
    const point = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    const touch = { ...point, pointerType: 'touch', pointerId: 7, isPrimary: true, bubbles: true };
    await button.dispatchEvent('pointerdown', touch);
    await expect(page.locator(MENU)).toBeVisible();
    // Lifting the finger ends with a click, as on a real device
    await button.dispatchEvent('pointerup', touch);
    await button.dispatchEvent('click', point);
});

When('I right-click the watchlist button', async ({ page }) => {
    await page.locator('#open-watchlist').click({ button: 'right' });
    await expect(page.locator(MENU)).toBeVisible();
});

When('I choose {string} from the header menu', async ({ page }, label: string) => {
    await page.locator(MENU).getByRole('menuitem', { name: label, exact: true }).click();
});

When('I open the copied watchlist link without a watchlist of my own', async ({ page }) => {
    const link = await clipboardLink(page);
    expect(link).toContain(FRAGMENT);
    await page.evaluate(() => { localStorage.removeItem('shop-trades-favorites'); });
    await openWatchlistFragment(page, link.slice(link.indexOf(FRAGMENT) + FRAGMENT.length));
});

When('I open a watchlist link with the text {string}', async ({ page }, text: string) => {
    await openWatchlistFragment(page, text);
});

Then('the cart dialog should be closed', async ({ page }) => {
    await expect(page.locator('#cart-dialog')).toBeHidden();
});

Then('the header menu should offer {string}', async ({ page }, label: string) => {
    await expect(page.locator(MENU).getByRole('menuitem', { name: label, exact: true })).toBeVisible();
});

Then('every action of the header menu should be disabled', async ({ page }) => {
    const items = page.locator(`${MENU} [role="menuitem"]`);
    await expect(items).toHaveCount(2);
    for (const item of await items.all()) { await expect(item).toBeDisabled(); }
});

Then('the list should show only the items of the link', async ({ page }) => {
    const link = await clipboardLink(page);
    const names = new Set(decodeURIComponent(link.slice(link.indexOf(FRAGMENT) + FRAGMENT.length)).split(','));
    const stars = page.locator(`${TRADE_ROW} .favorite-star`);
    await expect(stars.first()).toBeVisible();
    const shownItems = async (): Promise<string[]> => {
        const attributes = await stars.evaluateAll(all => all.map(star => (star instanceof HTMLElement ? star.dataset['item'] : undefined) ?? ''));
        return attributes.map(item => item.toLowerCase());
    };
    await expect.poll(async () => {
        const items = await shownItems();
        return items.length > 0 && items.every(item => names.has(item));
    }).toBe(true);
});
