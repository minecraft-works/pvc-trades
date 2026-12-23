/**
 * Step definitions for device sync when things go wrong (ADR-045): a lost
 * connection, a device removed while it was closed, and messages from a
 * newer server. The phone is the `phone` fixture; the fake sync server
 * drops and refuses its sockets while its network is down.
 */
import { expect } from '@playwright/test';

import { waitForTrades } from '../../tests/helpers/app';
import { SYNC_URL } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';
import { closeSyncDialog, openSyncDialog } from './helpers/sync';

When('my phone loses its connection', async ({ phone, syncServer }) => {
    await phone.context().setOffline(true);
    syncServer.disconnect(phone);
});

When('my phone\'s browser goes offline without a word from its socket', async ({ phone }) => {
    // The network is gone but no close reaches the socket (as on a train): only the browser's `offline` event tells
    await phone.context().setOffline(true);
});

When('my phone\'s connection is back', async ({ phone, syncServer }) => {
    syncServer.reconnect(phone);
    // The browser says it is online again, and the page reconnects at once
    await phone.context().setOffline(false);
});

Then('my phone should say it is offline', async ({ phone }) => {
    await openSyncDialog(phone);
    await expect(phone.locator('#sync-status')).toContainText('Offline');
    await closeSyncDialog(phone);
});

When('I close the app on my phone', async ({ phone }) => {
    await phone.goto('about:blank');
});

When('I open the app on my phone again', async ({ phone }) => {
    await phone.goto('./');
    await waitForTrades(phone);
});

Then('sync should be off on my phone', async ({ phone }) => {
    await openSyncDialog(phone);
    await expect(phone.locator('#sync-turn-on')).toBeVisible();
});

/** The sync Worker's device list (`GET /devices`) */
const DEVICE_LIST = `${SYNC_URL}devices`;

Given('the sync server can\'t list the devices', async ({ page }) => {
    await page.route(DEVICE_LIST, route => (route.request().method() === 'GET' ? route.abort('internetdisconnected') : route.fallback()));
});

When('the sync server can list the devices again', async ({ page }) => {
    await page.unroute(DEVICE_LIST);
});

When(/^I open Sync on my (laptop|phone)$/u, async ({ page, phone }, device: string) => {
    await openSyncDialog(device === 'phone' ? phone : page);
});

When('I press {string} in Sync on my laptop', async ({ page }, name: string) => {
    await page.locator('#sync-dialog').getByRole('button', { name, exact: true }).click();
});

When('I press Try again under the devices on my laptop', async ({ page }) => {
    await page.locator('#sync-devices-retry').click();
});

Then('my laptop should say it couldn\'t list the devices', async ({ page }) => {
    await expect(page.locator('.sync-devices-failed')).toContainText('Couldn’t list the devices');
    await expect(page.locator('#sync-dialog')).not.toContainText('Loading');
});

Then('my laptop should show no pairing code', async ({ page }) => {
    await expect(page.locator('#sync-add-device')).toBeVisible();
    await expect(page.locator('#sync-code')).toHaveCount(0);
});

When('the sync server sends my phone a message of a type it does not know', ({ phone, syncServer }) => {
    syncServer.sendToPage(phone, { type: 'announcement', text: 'Version 2 is here', v: 2 });
});

When('the sync server adds fields my phone does not know to its messages', ({ phone, syncServer }) => {
    syncServer.addUnknownFields(phone, { hint: 'from a newer server', priority: 3 });
});

When('the sync server sends my phone a watched {string} with an entry of a collection it does not know', ({ phone, syncServer }, item: string) => {
    syncServer.sendToPage(phone, {
        type: 'changes',
        rev: 1,
        by: 'bmV3ZXIgc2VydmVy',
        entries: [
            { c: 'notes', k: 'shop:100,64,200,overworld', v: { text: 'Restocks on Sundays' } },
            { c: 'watchlist', k: item, v: { addedAt: Date.now() } },
        ],
    });
});

Then('my phone\'s watchlist should hold {string}', async ({ phone }, item: string) => {
    await expect.poll(() => phone.evaluate(name => globalThis.__favoritesStore.has(name), item)).toBe(true);
});
