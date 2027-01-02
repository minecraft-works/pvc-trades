/**
 * Watchlist price drop alert step definitions (features/price-alerts.feature).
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
import { dataMockOf, setDataMock } from './helpers/dynamic-data';
import { fullChestStock } from './helpers/full-chest';
import { waitForAnimationFrames } from './helpers/page';

const FAVORITES_KEY = 'shop-trades-favorites';
const ALERT_PRICES_KEY = 'shop-trades-alert-prices';
const ALERT_NOTIFY_KEY = 'shop-trades-alert-notify';
const ALERT_TOAST = '.toast.toast-alert';
/** Sells the watched item first, setting its reference price */
const FIRST_SHOP = { name: 'Elytra Emporium', x: 900 };
/** Starts selling it later, cheaper */
const CHEAP_SHOP = { name: 'Cheap Wings', x: 950 };
const HOUR_MS = 3_600_000;

/** What the stubbed Notification API recorded */
interface NotificationLog {
    requests: number;
    shown: { title: string; body?: string | undefined; data?: { url?: string } | undefined }[];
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
    }, ALERT_PRICES_KEY);
}

/**
 * Whether a watched item has drop alerts on (they are unless turned off).
 * @param page
 */
async function alertsOn(page: Page): Promise<boolean> {
    return page.evaluate((key) => {
        const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as { alert?: boolean }[];
        return saved.some(favorite => favorite.alert !== false);
    }, FAVORITES_KEY);
}

/**
 * Let the app refresh its shop data and, while an item has alerts on, wait
 * until the alerts were checked (they save the check time).
 * @param page
 */
async function refreshAndWaitForCheck(page: Page): Promise<void> {
    const before = await lastCheckAt(page);
    const checks = await alertsOn(page);
    await page.evaluate(() => globalThis.refreshShopData());
    if (checks) {
        await expect.poll(() => lastCheckAt(page), { message: 'price alerts checked' }).not.toBe(before);
    }
    await waitForAnimationFrames(page);
}

/**
 * The game's item type of a name: "Blaze rod" is BLAZE_ROD
 * @param name - Item name
 * @returns Its type
 */
function itemType(name: string): string {
    return name.toUpperCase().replaceAll(' ', '_');
}

/**
 * A shop selling one item for a price in a currency
 * @param shop - Its name and x coordinate
 * @param shop.name - Its name
 * @param shop.x - Its x coordinate
 * @param offer - What it sells, for how much of which currency
 * @param offer.item - The item sold, e.g. "Elytra"
 * @param offer.price - How many of the currency one costs
 * @param offer.currency - The currency, e.g. "Diamond"
 * @returns The shop, in the shop data's shape
 */
function shopSelling(shop: { readonly name: string; readonly x: number }, offer: { readonly item: string; readonly price: number; readonly currency: string }): Parameters<DynamicDataMock['addShop']>[0] {
    return {
        shopName: shop.name,
        shopOwner: 'Wing',
        location: `${shop.x}.0, 64.0, 900.0`,
        world: 'World',
        recipes: [{
            resultItem: { type: itemType(offer.item), name: offer.item, amount: 1 },
            item1: { type: itemType(offer.currency), name: offer.currency, amount: offer.price },
            stock: 3,
        }],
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
    setDataMock(page, mock);
    // Refresh timers wait for the clock, so only refreshShopData() refreshes
    await page.clock.install();
    await setupFastRefreshConfig(page, 60_000);
    await setupDynamicDataMock(page, mock);
});

Given('my watchlist has {string}', async ({ page }, itemName: string) => {
    await seedWatchlist(page, [{ itemName, addedAt: 1_700_000_000_000 }]);
});

Given('my watchlist has {string} with its price drop alert off', async ({ page }, itemName: string) => {
    await seedWatchlist(page, [{ itemName, addedAt: 1_700_000_000_000, alert: false }]);
});

Given('my watchlist was saved by an older version with a threshold and a target price on {string} and a broken entry', async ({ page }, itemName: string) => {
    await seedWatchlist(page, [
        { itemName, maxDeviation: -25, targetPrice: { amount: 9, currency: 'diamond' }, addedAt: 1_700_000_000_002 },
        { itemName: 'totem', addedAt: 'last week' },
        { itemName: 'beacon', addedAt: 1_700_000_000_001 },
    ]);
});

Given('a shop sells {string} for {int} {string}', ({ page }, item: string, price: number, currency: string) => {
    dataMockOf(page).addShop(shopSelling(FIRST_SHOP, { item, price, currency }));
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
    if (await alertsOn(page)) {
        // The first check after loading (nothing to announce yet) has run
        await expect.poll(() => lastCheckAt(page), { message: 'price alerts checked' }).toBeDefined();
    }
});

// ============================================================================
// WHEN
// ============================================================================

When('I open the watchlist', async ({ page }) => {
    await page.locator('#open-watchlist').click();
    await expect(page.locator('#favorites-dialog')).toBeVisible();
});

When('a shop starts selling {string} for {int} {string}', async ({ page }, item: string, price: number, currency: string) => {
    dataMockOf(page).addShop(shopSelling(CHEAP_SHOP, { item, price, currency }));
    await refreshAndWaitForCheck(page);
});

When('a shop whose chest is full starts selling {string} for {int} {string}', async ({ page }, item: string, price: number, currency: string) => {
    const shop = shopSelling(CHEAP_SHOP, { item, price, currency });
    dataMockOf(page).addShop({ ...shop, recipes: shop.recipes.map(recipe => ({ ...recipe, stock: fullChestStock(recipe.resultItem.type, recipe.resultItem.amount) })) });
    await refreshAndWaitForCheck(page);
});

When('a shop of {string} starts selling {string} for {int} {string}', async ({ page }, owner: string, item: string, price: number, currency: string) => {
    dataMockOf(page).addShop({ ...shopSelling(CHEAP_SHOP, { item, price, currency }), shopOwner: owner });
    await refreshAndWaitForCheck(page);
});

When('the shop data changes while the {string} offer stays', async ({ page }, item: string) => {
    const { shops } = dataMockOf(page);
    expect(shops.find(shop => shop.shopName === CHEAP_SHOP.name)?.recipes[0]?.resultItem.name, 'the cheaper offer stays').toBe(item);
    dataMockOf(page).addTrade('Gold Ingot', 'GOLD_INGOT', 'Emerald', 'EMERALD', 3);
    await refreshAndWaitForCheck(page);
});

When('the cheaper {string} offer is gone', async ({ page }, item: string) => {
    const { shops } = dataMockOf(page);
    const index = shops.findIndex(shop => shop.shopName === CHEAP_SHOP.name);
    expect(shops[index]?.recipes[0]?.resultItem.name, 'the cheaper offer to remove').toBe(item);
    shops.splice(index, 1);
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

Then('the price drop alert of {string} is on', async ({ page }, itemName: string) => {
    await expect(page.getByRole('button', { name: `Price drop alert for ${itemName}` })).toHaveAttribute('aria-pressed', 'true');
});

Then('the price drop alert of {string} is off', async ({ page }, itemName: string) => {
    await expect(page.getByRole('button', { name: `Price drop alert for ${itemName}` })).toHaveAttribute('aria-pressed', 'false');
});

When('I click the price drop alert of {string}', async ({ page }, itemName: string) => {
    await page.getByRole('button', { name: `Price drop alert for ${itemName}` }).click();
});

Then('the watchlist explains that drops of {int}% or more alert', async ({ page }, percent: number) => {
    await expect(page.locator('#favorites-alerts-bar')).toContainText(`drops by ${percent}% or more`);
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

Then('the alert sound played once', async ({ page }) => {
    await expect.poll(() => page.evaluate(() => globalThis.__alertSounds)).toBe(1);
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

When('the service worker asks to open the {string} search', async ({ page }, query: string) => {
    // What the PWA service worker posts after a notification click (src/pwa/service-worker.ts)
    await page.evaluate((buy) => {
        const url = `${location.origin}${location.pathname}?buy=${encodeURIComponent(buy)}`;
        navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'open-search', url } }));
    }, query);
});

Then('the watchlist does not offer notifications', async ({ page }) => {
    const bar = page.locator('#favorites-alerts-bar');
    await expect(bar).toContainText('drops by');
    await expect(bar.getByRole('button')).toHaveCount(0);
});
