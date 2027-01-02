/**
 * Step definitions for the Sync dialog's pairing code and device list while
 * the server changes them (ADR-068): a code that expires, a device that joins
 * with it, and a device removed on another device.
 */
import { expect, type Page } from '@playwright/test';

import { SYNC_URL } from '../../tests/helpers/endpoints';
import { Then, When } from './fixtures';
import { openSyncDialog } from './helpers/sync';

/** The pairing codes each page asked the server for (`POST /pairing`), counted from the first one shown */
const codeRequests = new WeakMap<Page, number>();

/**
 * Count a page's requests for a pairing code from now on
 * @param page - Device
 */
function countCodeRequests(page: Page): void {
    if (codeRequests.has(page)) { return; }
    codeRequests.set(page, 0);
    page.on('request', (request) => {
        if (request.method() === 'POST' && request.url() === `${SYNC_URL}pairing`) { codeRequests.set(page, (codeRequests.get(page) ?? 0) + 1); }
    });
}

When('I show a pairing code in Sync on my laptop', async ({ page, syncServer }) => {
    countCodeRequests(page);
    await openSyncDialog(page);
    await page.locator('#sync-add-device').click();
    syncServer.lastCode = (await page.locator('#sync-code').textContent() ?? '').trim();
    expect(syncServer.lastCode).not.toBe('');
});

When('I tap {string} in Sync on my laptop, a full touch target', async ({ page, syncServer }, name: string) => {
    countCodeRequests(page);
    await openSyncDialog(page);
    const button = page.locator('#sync-dialog').getByRole('button', { name, exact: true });
    // The dialog draws its controls once its code and the account's state are in
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await button.tap();
    syncServer.lastCode = (await page.locator('#sync-code').textContent() ?? '').trim();
});

When('the game mod joins with the code shown on my laptop', async ({ syncServer }) => {
    syncServer.game = await syncServer.pairGame(syncServer.lastCode);
});

When('I make a new code with the keyboard in Sync on my laptop', async ({ page }) => {
    await page.locator('#sync-new-code').focus();
    await page.keyboard.press('Enter');
});

When('I remove the game mod on my laptop', async ({ page }) => {
    await openSyncDialog(page);
    await page.locator('.sync-device', { hasText: 'PVC Trades mod' }).locator('.sync-remove').click();
    await expect(page.locator('.sync-device', { hasText: 'PVC Trades mod' })).toHaveCount(0);
});

Then('my laptop should say the code expired, with no new code asked for', async ({ page }) => {
    await expect(page.locator('#sync-dialog .sync-pairing')).toContainText('The code expired');
    await expect(page.locator('#sync-code')).toHaveCount(0);
    expect(codeRequests.get(page)).toBe(1);
});

Then('my laptop should show a new pairing code', async ({ page, syncServer }) => {
    await expect(page.locator('#sync-code')).toBeVisible();
    await expect(page.locator('#sync-code')).not.toHaveText(syncServer.lastCode);
    expect(codeRequests.get(page)).toBe(2);
});

Then('my laptop should say {string} was added with the code', async ({ page }, name: string) => {
    await expect(page.locator('#sync-device-added')).toHaveText(`${name} was added with the code.`);
    await expect(page.locator('#sync-code')).toHaveCount(0);
    await expect(page.locator('#sync-add-device')).toBeVisible();
});
