/**
 * Watchlist price alert step definitions (features/price-alerts.feature).
 * Shop data changes through a dynamic mock and the dev build's
 * refreshShopData() hook; time moves with Playwright's clock.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import {
    createDynamicDataMock,
    type DynamicDataMock,
    setupDynamicDataMock,
    setupFastRefreshConfig,
} from '../../tests/helpers/data-refresh-mocks';
import { Given, Then, When } from './fixtures';
import { waitForAnimationFrames } from './helpers/page';

const FAVORITES_KEY = 'shop-trades-favorites';
const ALERTS_SEEN_KEY = 'shop-trades-alerts-seen';
const ALERT_NOTIFY_KEY = 'shop-trades-alert-notify';
const ALERT_TOAST = '.toast.toast-alert';
const ELYTRA_SHOP = 'Elytra Emporium';
const HOUR_MS = 3_600_000;

/** What the stubbed Notification API recorded */
interface NotificationLog {
    requests: number;
    shown: { title: string; body?: string | undefined; data?: { url?: string } | undefined }[];
}

const dataMocks = new WeakMap<Page, DynamicDataMock>();

function dataMockOf(page: Page): DynamicDataMock {
    const mock = dataMocks.get(page);
    if (!mock) { throw new Error('The dynamic data mock is not set up'); }
    return mock;
}

/**
 * Save a watchlist before the app loads (only if none is saved yet, so a reload keeps changes).
 * @param page
 * @param favorites
 */
async function seedWatchlist(page: Page, favorites: readonly unknown[]): Promise<void> {
    await page.addInitScript(({ key, value }) => {
        try {
            if (localStorage.getItem(key) === null) { localStorage.setItem(key, value); }
        } catch { /* about:blank has no storage */ }
    }, { key: FAVORITES_KEY, value: JSON.stringify(favorites) });
}

/**
 * When the last alert check ran, from the saved alert state.
 * @param page
 */
async function lastCheckAt(page: Page): Promise<number | undefined> {
    return page.evaluate((key) => {
        const saved = localStorage.getItem(key);
        return saved ? (JSON.parse(saved) as { checkedAt?: number }).checkedAt : undefined;
    }, ALERTS_SEEN_KEY);
}

/**
 * Let the app refresh its shop data and, while an item has alerts on, wait
 * until the alerts were checked (they save the check time).
 * @param page
 */
async function refreshAndWaitForCheck(page: Page): Promise<void> {
    const before = await lastCheckAt(page);
    const alertsOn = await page.evaluate((key) => {
        const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as { alert?: boolean }[];
        return saved.some(favorite => favorite.alert === true);
    }, FAVORITES_KEY);
    await page.evaluate(() => globalThis.refreshShopData());
    if (alertsOn) {
        await expect.poll(() => lastCheckAt(page), { message: 'price alerts checked' }).not.toBe(before);
    }
    await waitForAnimationFrames(page);
}

function elytraShop(price: number): Parameters<DynamicDataMock['addShop']>[0] {
    return {
        shopName: ELYTRA_SHOP,
        shopOwner: 'Wing',
        location: '900.0, 64.0, 900.0',
        world: 'World',
        recipes: [{ resultItem: { type: 'ELYTRA', name: 'Elytra', amount: 1 }, item1: { type: 'DIAMOND', name: 'Diamond', amount: price }, stock: 3 }],
    };
}

function rowOf(page: Page, itemName: string) {
    return page.locator(`.favorites-item[data-item="${itemName}"]`);
}

// ============================================================================
// GIVEN
// ============================================================================

Given('the trade viewer runs with changing shop data and a controlled clock', async ({ page }) => {
    const mock = createDynamicDataMock();
    dataMocks.set(page, mock);
    // Refresh timers wait for the clock, so only refreshShopData() refreshes
    await page.clock.install();
    await setupFastRefreshConfig(page, 60_000);
    await setupDynamicDataMock(page, mock);
});

Given('my watchlist has {string}', async ({ page }, itemName: string) => {
    await seedWatchlist(page, [{ itemName, addedAt: 1_700_000_000_000 }]);
});

Given('my watchlist alerts when {string} costs at most {int} {string}', async ({ page }, itemName: string, amount: number, currency: string) => {
    await seedWatchlist(page, [{ itemName, addedAt: 1_700_000_000_000, targetPrice: { amount, currency }, alert: true }]);
});

Given('my watchlist was saved by an older version with {string} at {int}% and a broken entry', async ({ page }, itemName: string, threshold: number) => {
    await seedWatchlist(page, [
        { itemName, maxDeviation: threshold, addedAt: 1_700_000_000_002 },
        { itemName: 'totem', addedAt: 'last week' },
        { itemName: 'beacon', addedAt: 1_700_000_000_001 },
    ]);
});

/**
 * Replace the Notification API with a stub that records what the page asks for.
 * @param page
 * @param pageNotifications - 'throws' acts like Android, where only a service worker can show notifications
 */
async function stubNotifications(page: Page, pageNotifications: 'work' | 'throws'): Promise<void> {
    await page.addInitScript(({ notifyKey, throws }) => {
        const log: NotificationLog = { requests: 0, shown: [] };
        class FakeNotification {
            // Granted once asked, or when an earlier visit turned notifications on
            static get permission(): NotificationPermission {
                return log.requests > 0 || localStorage.getItem(notifyKey) === 'on' ? 'granted' : 'default';
            }
            static requestPermission(): Promise<NotificationPermission> {
                log.requests++;
                return Promise.resolve('granted');
            }
            constructor(title: string, options: NotificationOptions = {}) {
                if (throws) { throw new TypeError('Illegal constructor. Use ServiceWorkerRegistration.showNotification() instead.'); }
                log.shown.push({ title, body: options.body, data: options.data as { url?: string } });
            }
            addEventListener(): void { /* clicks are not simulated */ }
            close(): void { /* nothing to close */ }
        }
        Object.defineProperties(globalThis, {
            Notification: { value: FakeNotification, configurable: true, writable: true },
            __notificationLog: { value: log, configurable: true },
        });
    }, { notifyKey: ALERT_NOTIFY_KEY, throws: pageNotifications === 'throws' });
}

Given('the browser can show notifications', async ({ page }) => {
    await stubNotifications(page, 'work');
});

Given('the browser can only show notifications through a service worker', async ({ page }) => {
    await stubNotifications(page, 'throws');
});

Given('notifications for price alerts are on', async ({ page }) => {
    await page.addInitScript((key) => {
        try { localStorage.setItem(key, 'on'); } catch { /* about:blank has no storage */ }
    }, ALERT_NOTIFY_KEY);
});

Given('I open the trade viewer', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.trade-row').first()).toBeVisible();
    const alertsOn = await page.evaluate((key) => (localStorage.getItem(key) ?? '').includes('"alert":true'), FAVORITES_KEY);
    if (alertsOn) {
        // The first check after loading (nothing to announce yet) has run
        await expect.poll(() => lastCheckAt(page), { message: 'price alerts checked' }).toBeDefined();
    }
});

// ============================================================================
// WHEN
// ============================================================================

When('I open the watchlist', async ({ page }) => {
    await page.locator('#add-to-watchlist').click();
    await expect(page.locator('#favorites-dialog')).toBeVisible();
});

When('I set the target price of {string} to {int} {string}', async ({ page }, itemName: string, amount: number, currency: string) => {
    const row = rowOf(page, itemName);
    await row.locator('.edit-favorite').click();
    await row.getByRole('spinbutton', { name: `Alert price per item for ${itemName}` }).fill(String(amount));
    await row.getByRole('combobox', { name: 'Alert price currency' }).selectOption({ label: currency });
    await row.locator('.save-favorite').click();
});

When('a shop starts selling {string} for {int} {string}', async ({ page }, _item: string, price: number, _currency: string) => {
    dataMockOf(page).addShop(elytraShop(price));
    await refreshAndWaitForCheck(page);
});

When('the shop data changes while the {string} offer stays', async ({ page }, _item: string) => {
    dataMockOf(page).addTrade('Gold Ingot', 'GOLD_INGOT', 'Emerald', 'EMERALD', 3);
    await refreshAndWaitForCheck(page);
});

When('the {string} offer is gone', async ({ page }, _item: string) => {
    const { shops } = dataMockOf(page);
    shops.splice(shops.findIndex(shop => shop.shopName === ELYTRA_SHOP), 1);
    await refreshAndWaitForCheck(page);
});

When(/^(\d+) hours? pass(?:es)?$/, async ({ page }, hours: string) => {
    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(now + Number(hours) * HOUR_MS);
});

When('I dismiss the price alert', async ({ page }) => {
    await page.locator(ALERT_TOAST).getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.locator(ALERT_TOAST)).toHaveCount(0);
});

When('I click {string} on the price alert', async ({ page }, label: string) => {
    await page.locator(ALERT_TOAST).getByRole('button', { name: label }).click();
});

When('I click {string} in the watchlist', async ({ page }, label: string) => {
    await page.locator('#favorites-dialog').getByRole('button', { name: label }).click();
});

When('the tab goes to the background', async ({ page }) => {
    // The alerts read document.visibilityState; no visibilitychange, so polling stays as it is
    await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    });
});

// ============================================================================
// THEN
// ============================================================================

Then('the watchlist shows {string}', async ({ page }, itemName: string) => {
    await expect(rowOf(page, itemName)).toBeVisible();
});

Then('the watchlist shows {string} with {string}', async ({ page }, itemName: string, text: string) => {
    await expect(rowOf(page, itemName).locator('.favorites-item-display')).toContainText(text);
});

Then('the price alert of {string} is on', async ({ page }, itemName: string) => {
    await expect(page.getByRole('button', { name: `Price alert for ${itemName}` })).toHaveAttribute('aria-pressed', 'true');
});

Then('the price alert of {string} is off', async ({ page }, itemName: string) => {
    await expect(page.getByRole('button', { name: `Price alert for ${itemName}` })).toHaveAttribute('aria-pressed', 'false');
});

Then('I see the price alert {string}', async ({ page }, message: string) => {
    await expect(page.locator(ALERT_TOAST)).toHaveCount(1);
    await expect(page.locator(ALERT_TOAST).locator('.toast-message')).toHaveText(message);
    await expect(page.locator(ALERT_TOAST)).toHaveAttribute('role', 'alert');
});

Then('no price alert is shown', async ({ page }) => {
    await expect(page.locator(ALERT_TOAST)).toHaveCount(0);
});

Then('the Buying search is {string}', async ({ page }, query: string) => {
    await expect(page.locator('#searchWant')).toHaveValue(query);
    expect(new URL(page.url()).searchParams.get('buy')).toBe(query);
});

Then('the trade list shows an {string} trade', async ({ page }, itemName: string) => {
    await expect(page.locator('.trade-row').filter({ hasText: itemName }).first()).toBeVisible();
});

Then('notification permission has not been requested', async ({ page }) => {
    expect(await page.evaluate(() => (globalThis as unknown as { __notificationLog: NotificationLog }).__notificationLog.requests)).toBe(0);
});

Then('notification permission has been requested', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __notificationLog: NotificationLog }).__notificationLog.requests)).toBe(1);
});

Then('the watchlist says notifications are on', async ({ page }) => {
    await expect(page.locator('#favorites-alerts-bar')).toContainText('Notifications on');
    await expect(page.locator('#favorites-alerts-bar').getByRole('button', { name: 'Turn off notifications' })).toBeVisible();
});

Then('a system notification {string} opens the {string} search', async ({ page }, title: string, query: string) => {
    const shown = () => page.evaluate(() => (globalThis as unknown as { __notificationLog: NotificationLog }).__notificationLog.shown);
    await expect.poll(async () => {
        const list = await shown();
        return list.length;
    }).toBe(1);
    const [notification] = await shown();
    expect(notification?.title).toBe(title);
    expect(new URL(notification?.data?.url ?? '').searchParams.get('buy')).toBe(query);
});

When('I clear the target price of {string}', async ({ page }, itemName: string) => {
    const row = rowOf(page, itemName);
    await row.locator('.edit-favorite').click();
    await row.getByRole('spinbutton', { name: `Alert price per item for ${itemName}` }).fill('');
    await row.locator('.save-favorite').click();
});

When('I type {string} as the target price of {string} and save', async ({ page }, amount: string, itemName: string) => {
    const row = rowOf(page, itemName);
    await row.locator('.edit-favorite').click();
    const input = row.getByRole('spinbutton', { name: `Alert price per item for ${itemName}` });
    await input.fill('');
    await input.pressSequentially(amount);
    await row.locator('.save-favorite').click();
});

When('the service worker asks to open the {string} search', async ({ page }, query: string) => {
    // What the PWA service worker posts after a notification click (src/pwa/service-worker.ts)
    await page.evaluate((buy) => {
        const url = `${location.origin}${location.pathname}?buy=${encodeURIComponent(buy)}`;
        navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'open-search', url } }));
    }, query);
});

Then('the price alert of {string} cannot be turned on', async ({ page }, itemName: string) => {
    await expect(page.getByRole('button', { name: `Price alert for ${itemName}` })).toBeDisabled();
});

Then('the target price field of {string} is marked invalid', async ({ page }, itemName: string) => {
    const row = rowOf(page, itemName);
    await expect(row.getByRole('spinbutton', { name: `Alert price per item for ${itemName}` })).toHaveAttribute('aria-invalid', 'true');
    await expect(row.locator('.save-favorite')).toBeVisible();
});

Then('the saved target price of {string} is still {int} {string}', async ({ page }, itemName: string, amount: number, currency: string) => {
    const saved = await page.evaluate(({ key, name }) => {
        const favorites = JSON.parse(localStorage.getItem(key) ?? '[]') as { itemName: string; targetPrice?: unknown }[];
        return favorites.find(favorite => favorite.itemName === name)?.targetPrice;
    }, { key: FAVORITES_KEY, name: itemName });
    expect(saved).toEqual({ amount, currency });
});

Then('the watchlist does not offer notifications', async ({ page }) => {
    await expect(page.locator('#favorites-alerts-bar')).toBeHidden();
});