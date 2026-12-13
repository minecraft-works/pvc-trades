/**
 * Step definitions for device sync when things go wrong (ADR-045): a lost
 * connection, a device removed while it was closed, and messages from a
 * newer server. The phone is the `phone` fixture; the fake sync server
 * drops and refuses its sockets while its network is down.
 */
import { expect } from '@playwright/test';

import { waitForTrades } from '../../tests/helpers/app';
import { Then, When } from './fixtures';
import { closeSyncDialog, openSyncDialog } from './helpers/sync';

When('my phone loses its connection', async ({ phone, syncServer }) => {
    await phone.context().setOffline(true);
    syncServer.disconnect(phone);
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

When('the sync server sends my phone a message of a type it does not know', ({ phone, syncServer }) => {
    syncServer.sendToPage(phone, { type: 'announcement', text: 'Version 2 is here', v: 2 });
});

When('the sync server adds fields my phone does not know to its messages', ({ phone, syncServer }) => {
    syncServer.addUnknownFields(phone, { hint: 'from a newer server', priority: 3 });
});
