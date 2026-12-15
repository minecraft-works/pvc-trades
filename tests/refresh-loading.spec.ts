/**
 * The shop data refreshes are a chunk of their own (refresh-loader, ADR-021),
 * started after the first render. When it fails to load, a later refresh
 * (back online) loads it and starts the refreshes from the initial load.
 */

import { openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';
import { mockConfigRoute } from './helpers/test-config';

/** The refreshes' chunk: `src/data-loader/refresh-loader.ts` on the dev server, `assets/refresh-loader-<hash>.js` in a build */
const REFRESH_CHUNK = /\/refresh-loader(?:\.ts|-[\w-]+\.js)(?:\?|$)/;

const REFRESH_MS = 60_000;

const FARM = {
    shopOwner: 'Ann',
    location: '100.0, 64.0, 200.0',
    world: 'world',
    recipes: [
        { resultItem: { type: 'PAPER', name: '', amount: 1 }, item1: { type: 'EMERALD', name: '', amount: 2 }, stock: 5 },
        { resultItem: { type: 'BREAD', name: '', amount: 16 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 5 },
    ],
};

const MINE = {
    shopOwner: 'Ben',
    location: '-20.0, 70.0, 40.0',
    world: 'world',
    recipes: [{ resultItem: { type: 'COAL', name: '', amount: 16 }, item1: { type: 'EMERALD', name: '', amount: 1 }, stock: 3 }],
};

test('refreshes whose code failed to load start from the initial load once it loads', async ({ page }) => {
    await page.clock.install();
    let shops = [FARM];
    let dataRequests = 0;
    let chunkAborts = 0;
    let chunkBlocked = true;
    await mockConfigRoute(page, { dataRefreshMs: REFRESH_MS });
    // A mapping rule the refreshes must keep using: paper is sold as a certificate
    await page.route('**/trade_conversions.json', route => route.fulfill({ json: [{ item: 'PAPER', customName: 'CERTIFICATE' }] }));
    await page.route('**/data.json', (route) => {
        dataRequests++;
        return route.fulfill({ json: { data: shops } });
    });
    await page.route(REFRESH_CHUNK, async (route) => {
        if (!chunkBlocked) {
            await route.continue();
            return;
        }
        chunkAborts++;
        await route.abort('internetdisconnected');
    });

    await openApp(page);
    const rows = page.locator('.trade-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Certificate' })).toHaveCount(1);
    // Both tries of the initial load (alongside the data, and to start after the first render) failed
    await expect.poll(() => chunkAborts).toBe(2);
    chunkBlocked = false;

    // Back online: the refresh loads its code, starts from the initial load and brings the new shop
    shops = [FARM, MINE];
    await page.evaluate(() => { globalThis.dispatchEvent(new Event('online')); });
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: 'Certificate' })).toHaveCount(1);

    // ...and the interval refreshes run
    const requestsBefore = dataRequests;
    await page.clock.runFor(REFRESH_MS);
    await expect.poll(() => dataRequests).toBeGreaterThan(requestsBefore);
});
