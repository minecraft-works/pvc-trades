/**
 * The dev server never registers a service worker (ADR-026): it would cache
 * modules that change on every edit. Builds do, see tests/pwa.spec.ts (this
 * file is left out when E2E_PREVIEW=1 tests a build, see playwright.config.ts).
 */

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';

const SHOP_DATA = {
    data: [{
        location: '100.0, 64.0, 200.0',
        world: 'world',
        recipes: [{ resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 }, item1: { type: 'EMERALD', name: 'Emerald', amount: 8 }, stock: 10 }],
    }],
};

test.describe('Service worker on the dev server', () => {
    test.use({ serviceWorkers: 'allow' });

    test('is never registered, and its code is never loaded', async ({ page }) => {
        const pwaRequests: string[] = [];
        page.on('request', (request) => {
            if (/\/pwa\/|\/sw\.js/.test(request.url())) { pwaRequests.push(request.url()); }
        });
        await mockShopData(page, SHOP_DATA);
        await openApp(page);
        // Registration would start after the first data load, with the prefetches
        await page.waitForLoadState('networkidle');

        const registrations = await page.evaluate(async () => {
            const all = await navigator.serviceWorker.getRegistrations();
            return all.length;
        });
        expect(registrations).toBe(0);
        expect(pwaRequests).toEqual([]);
    });
});
