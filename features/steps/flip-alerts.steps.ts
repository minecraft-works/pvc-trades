/**
 * Flip alert step definitions (features/flip-alerts.feature). Shop data
 * changes through the dynamic mock of the price alert steps; the app counts
 * its flip checks in `__flipAlertChecks` (dev and e2e builds) so the steps
 * know when a refresh was checked.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { dataMockOf } from './helpers/dynamic-data';
import { waitForAnimationFrames } from './helpers/page';

const FLIP_ALERTS_KEY = 'shop-trades-flip-alerts';
const ALERT_TOAST = '.toast.toast-alert';
/** The bell in the Opportunities dialog's header */
const FLIP_BELL = '#flips-dialog .dialog-header button.flips-alert-toggle';
const FLIP_BELL_LABEL = 'Alert me when the top 3 flips change';

/** Stock of the buyer: a trip sells that many times, so the profit is its earnings less the cost of the items */
const SALES = 16;

interface ShownNotification {
    title: string;
    data?: { url?: string } | undefined;
}

/**
 * Shops that make a flip in an item worth `profit` Emerald: the seller gives 16
 * for an Emerald, the buyer pays an Emerald for 16 - profit of them (and takes
 * 16 sales), so a higher profit is also a higher margin.
 * @param page
 * @param item
 * @param profit
 */
function addFlipShops(page: Page, item: string, profit: number): void {
    const type = item.toUpperCase().replaceAll(' ', '_');
    const mock = dataMockOf(page);
    const shop = (kind: string, recipe: { gives: [number, string]; takes: [number, string]; stock: number }) => ({
        shopName: `${item} ${kind}`,
        shopOwner: `${item} ${kind}`,
        location: `${1000 + mock.shops.length * 50}.0, 64.0, 900.0`,
        world: 'World',
        recipes: [{
            resultItem: { type: recipe.gives[1], name: '', amount: recipe.gives[0] },
            item1: { type: recipe.takes[1], name: '', amount: recipe.takes[0] },
            stock: recipe.stock,
        }],
    });
    mock.addShop(shop('Seller', { gives: [16, type], takes: [1, 'EMERALD'], stock: 100 }));
    mock.addShop(shop('Buyer', { gives: [1, 'EMERALD'], takes: [SALES - profit, type], stock: SALES }));
}

function removeFlipShops(page: Page, item: string): void {
    const { shops } = dataMockOf(page);
    for (let index = shops.length - 1; index >= 0; index--) {
        if (shops[index]?.shopName.startsWith(`${item} `)) { shops.splice(index, 1); }
    }
}

async function checkCount(page: Page): Promise<number> {
    return (await page.evaluate(() => globalThis.__flipAlertChecks)) ?? 0;
}

/**
 * Let the app refresh its shop data and wait until the flip alert compared the best flips.
 * @param page
 */
async function refreshAndWaitForCheck(page: Page): Promise<void> {
    const before = await checkCount(page);
    await page.evaluate(() => globalThis.refreshShopData());
    await expect.poll(() => checkCount(page), { message: 'flip alert checked' }).toBeGreaterThan(before);
    await waitForAnimationFrames(page);
}

/**
 * Notifications the stubbed Notification API showed (see the price alert steps).
 * @param page
 */
function shownNotifications(page: Page): Promise<ShownNotification[]> {
    return page.evaluate(() => (globalThis as unknown as { __notificationLog: { shown: ShownNotification[] } }).__notificationLog.shown);
}

// ============================================================================
// GIVEN
// ============================================================================

Given('no other shops are open', ({ page }) => {
    dataMockOf(page).clear();
});

Given('the shops trade {string} in a flip worth {int} Emerald', ({ page }, item: string, profit: number) => {
    addFlipShops(page, item, profit);
});

Given('the flip alert is on', async ({ page }) => {
    await page.addInitScript((key) => {
        try { localStorage.setItem(key, 'on'); } catch { /* about:blank has no storage */ }
    }, FLIP_ALERTS_KEY);
});

Given('the flip alert has recorded the best flips', async ({ page }) => {
    await expect.poll(() => checkCount(page), { message: 'flip alert checked' }).toBeGreaterThan(0);
});

// ============================================================================
// WHEN
// ============================================================================

When('a flip in {string} worth {int} Emerald appears', async ({ page }, item: string, profit: number) => {
    addFlipShops(page, item, profit);
    await refreshAndWaitForCheck(page);
});

When('the shop data changes with a new flip in {string} worth {int} Emerald', async ({ page }, item: string, profit: number) => {
    addFlipShops(page, item, profit);
    await page.evaluate(() => globalThis.refreshShopData());
    await waitForAnimationFrames(page);
});

When('the flip in {string} is gone', async ({ page }, item: string) => {
    removeFlipShops(page, item);
    await refreshAndWaitForCheck(page);
});

When('the flip in {string} grows to {int} Emerald', async ({ page }, item: string, profit: number) => {
    removeFlipShops(page, item);
    addFlipShops(page, item, profit);
    await refreshAndWaitForCheck(page);
});

When('the flip in {string} worth {int} Emerald opens at another pair of shops too', async ({ page }, item: string, profit: number) => {
    // The same shop names and owners at new places: the same deal, so the same card
    addFlipShops(page, item, profit);
    await refreshAndWaitForCheck(page);
});

When('I turn on the flip alert', async ({ page }) => {
    await page.locator('#flips-dialog .dialog-header').getByRole('button', { name: FLIP_BELL_LABEL }).click();
    await expect(page.locator(FLIP_BELL)).toHaveAttribute('aria-pressed', 'true');
    // Turning it on records the best flips
    await expect.poll(() => checkCount(page), { message: 'flip alert checked' }).toBeGreaterThan(0);
});

When('I turn off the flip alert', async ({ page }) => {
    await page.locator('#flips-dialog .dialog-header').getByRole('button', { name: FLIP_BELL_LABEL }).click();
    await expect(page.locator(FLIP_BELL)).toHaveAttribute('aria-pressed', 'false');
});

When('I click {string} on the message', async ({ page }, label: string) => {
    await page.locator('#toast-region .toast').getByRole('button', { name: label }).click();
});

When('I close the Opportunities dialog', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect(page.locator('#flips-dialog')).toBeHidden();
});

When('I click {string} on the flip alert', async ({ page }, label: string) => {
    await page.locator(ALERT_TOAST).getByRole('button', { name: label }).click();
});

When('the service worker asks to open the Opportunities dialog', async ({ page }) => {
    // What the PWA service worker posts after a notification click (src/pwa/service-worker.ts)
    await page.evaluate(() => {
        const url = `${location.origin}${location.pathname}?flips=1`;
        navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'open-search', url } }));
    });
});

// ============================================================================
// THEN
// ============================================================================

Then('I see the flip alert {string}', async ({ page }, message: string) => {
    await expect(page.locator(ALERT_TOAST)).toHaveCount(1);
    await expect(page.locator(ALERT_TOAST).locator('.toast-message')).toHaveText(message);
});

Then('no flip alert is shown', async ({ page }) => {
    await expect(page.locator(ALERT_TOAST)).toHaveCount(0);
});

Then('the flips were not checked', async ({ page }) => {
    expect(await checkCount(page)).toBe(0);
});

Then('the flip alert bell is {word}', async ({ page }, state: string) => {
    await expect(page.locator(FLIP_BELL)).toHaveAttribute('aria-pressed', state === 'on' ? 'true' : 'false');
});

Then('the flip alert bell says {string}', async ({ page }, tooltip: string) => {
    await expect(page.locator(FLIP_BELL)).toHaveAttribute('title', tooltip);
});

Then('the flip alert is off for the next visit', async ({ page }) => {
    expect(await page.evaluate((key) => localStorage.getItem(key), FLIP_ALERTS_KEY)).not.toBe('on');
});

Then('the Opportunities dialog shows {int} flips', async ({ page }, count: number) => {
    await expect(page.getByRole('dialog', { name: 'Opportunities' })).toBeVisible();
    await expect(page.locator('.flip-card')).toHaveCount(count);
});

Then('the Buying search is empty', async ({ page }) => {
    await expect(page.locator('#searchWant')).toHaveValue('');
});

Then('a system notification {string} opens the Opportunities dialog', async ({ page }, title: string) => {
    await expect.poll(() => shownNotifications(page).then(list => list.length)).toBe(1);
    const shown = await shownNotifications(page);
    const [notification] = shown;
    expect(notification?.title).toBe(title);
    expect(new URL(notification?.data?.url ?? '').searchParams.has('flips')).toBe(true);
});
