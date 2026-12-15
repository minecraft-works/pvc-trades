/**
 * Hidden shops (ADR-042) load on demand: when the shop data is shown before
 * the hidden shops store has loaded, its arrival must still hide them.
 */
import type { Route } from '@playwright/test';

import { STORAGE_KEYS } from '../src/constants/storage-keys';
import { setupAdminShopDataMock } from './helpers/admin-shop-mocks';
import { expect, test } from './helpers/global-setup';

const STORE_CHUNK = /\/hidden-shops-store(?:\.ts|-[\w-]+\.js)(?:\?|$)/;

test('hidden shops leave the results when their store loads after the shop data', async ({ page }) => {
    await page.addInitScript(([key, value]) => { localStorage.setItem(key, value); }, [STORAGE_KEYS.HIDDEN_SHOPS, JSON.stringify([{ kind: 'owner', owner: 'PlayerOne' }])] as const);
    // Held until the shop data is shown
    const held: Route[] = [];
    await page.route(STORE_CHUNK, (route: Route) => { held.push(route); });
    await setupAdminShopDataMock(page);
    await page.goto('./');

    // The shop data first: nothing is hidden yet
    await expect(page.locator('.trade-row')).toHaveCount(5);
    await expect.poll(() => held.length).toBeGreaterThan(0);
    for (const route of held) { await route.continue(); }
    await expect(page.locator('.trade-row')).toHaveCount(4);
    await expect(page.locator('.trade-row .result-name', { hasText: 'Wheat' })).toHaveCount(0);
});
