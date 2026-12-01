/**
 * The shop data is parsed, processed and priced in a module worker
 * (ADR-032); without one the main thread does it, with the same result.
 */

import type { Page } from '@playwright/test';

import { openApp, waitForTrades } from './helpers/app';
import { MULTI_WORLD_SHOPS } from './helpers/data-refresh-mocks';
import { expect, test } from './helpers/global-setup';
import { mockConfigRoute } from './helpers/test-config';

const SHOP_DATA = {
    data: [
        {
            location: '100.0, 64.0, 200.0',
            world: 'world',
            recipes: [
                { resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 8 }, stock: 10 },
                { resultItem: { type: 'IRON_INGOT', name: 'Iron Ingot', amount: 4 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 1 }, stock: 10 },
            ],
        },
        {
            location: '300.0, 64.0, -50.0',
            world: 'world',
            recipes: [
                { resultItem: { type: 'GOLD_INGOT', name: 'Gold Ingot', amount: 2 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 3 }, stock: 5 },
            ],
        },
    ],
};

/**
 * Load the app, then refresh it with one more shop
 * @param page - Page
 * @returns Number of new trades the refresh reported
 */
async function loadAndRefresh(page: Page): Promise<number> {
    let data = SHOP_DATA;
    await mockConfigRoute(page);
    await page.route('**/data.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) }));
    await openApp(page);
    await expect(page.locator('.trade-row')).toHaveCount(3);

    data = {
        data: [...SHOP_DATA.data, {
            location: '-20.0, 70.0, 40.0',
            world: 'world',
            recipes: [{ resultItem: { type: 'COAL', name: 'Coal', amount: 16 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 1 }, stock: 3 }],
        }],
    };
    const newTrades = await page.evaluate(() => globalThis.refreshShopData());
    await expect(page.locator('.trade-row')).toHaveCount(4);
    return newTrades;
}

test.describe('Shop data processing', () => {
    test('runs in a worker', async ({ page }) => {
        const workers: string[] = [];
        page.on('worker', (worker) => { workers.push(worker.url()); });

        expect(await loadAndRefresh(page)).toBe(1);
        expect(workers.filter(url => url.includes('shop-data'))).toHaveLength(1);
    });

    test('runs on the main thread when the browser has no workers', async ({ page }) => {
        await page.addInitScript(() => { Reflect.deleteProperty(globalThis, 'Worker'); });

        expect(await loadAndRefresh(page)).toBe(1);
    });

    test('prices the same when the core currencies and block conversions arrive after the shop data', async ({ page }) => {
        const rowTexts = (): Promise<string[]> => page.locator('.trade-row').allInnerTexts();
        await mockConfigRoute(page);
        await page.route('**/data.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: MULTI_WORLD_SHOPS }) }));
        await openApp(page);
        const expected = await rowTexts();

        // The prices read both files: hold them until the shop data has fully arrived
        const shopDataArrived = page.waitForEvent('requestfinished', request => request.url().endsWith('/data.json'));
        await page.route(/\/(?:core_currencies|block_conversions)\.json$/, async (route) => {
            await shopDataArrived;
            await route.fallback();
        });
        await page.reload();
        await waitForTrades(page);

        // Same deals, so the same order
        expect(await rowTexts()).toEqual(expected);
    });
});
