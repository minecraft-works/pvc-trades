/**
 * Step definitions for device sync (ADR-045): a laptop (the `page` fixture),
 * a phone (a second browser context) and a scripted game mod, sharing a fake
 * sync server that runs the real Worker code.
 */
import { expect, type Page } from '@playwright/test';

import { waitForTrades } from '../../tests/helpers/app';
import { SYNC_URL } from '../../tests/helpers/endpoints';
import { routeMode, routeOrder, type SyncServerMock } from '../../tests/helpers/sync-server-mock';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';

const SYNC_DIALOG = '#sync-dialog';
const EMERALD_DIAMOND_ADD = '.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]';

/**
 * The page of a device
 * @param device - "laptop" or "phone"
 * @param page - The laptop
 * @param phone - The phone
 * @returns Its page
 */
function deviceOf(device: string, page: Page, phone: Page): Page {
    return device === 'phone' ? phone : page;
}

/**
 * Open the app with a sync server in the config
 * @param page - Device
 * @param server - The shared sync server
 * @param path - Query or fragment to open it with
 */
async function openWithSync(page: Page, server: SyncServerMock, path = ''): Promise<void> {
    await server.attach(page);
    await setupMultiWorldDataMock(page);
    await mockConfigRoute(page, { syncUrl: SYNC_URL });
    await page.goto(`./${path}`);
    await waitForTrades(page);
}

/**
 * Open the app on a device that hasn't opened it yet
 * @param page - Device
 * @param server - The shared sync server
 */
async function ensureOpen(page: Page, server: SyncServerMock): Promise<void> {
    if (page.url() === 'about:blank') { await openWithSync(page, server); }
}

async function openSyncDialog(page: Page): Promise<void> {
    if (await page.locator(SYNC_DIALOG).isVisible()) { return; }
    await page.locator('#open-sync').click();
    await expect(page.locator(SYNC_DIALOG)).toBeVisible();
}

async function closeSyncDialog(page: Page): Promise<void> {
    if (!await page.locator(SYNC_DIALOG).isVisible()) { return; }
    await page.keyboard.press('Escape');
    await expect(page.locator(SYNC_DIALOG)).toBeHidden();
}

async function expectSynced(page: Page): Promise<void> {
    await openSyncDialog(page);
    await expect(page.locator('#sync-status')).toHaveText('Synced');
}

async function turnOnSync(page: Page): Promise<void> {
    await openSyncDialog(page);
    await page.locator('#sync-turn-on').click();
    await expectSynced(page);
    await closeSyncDialog(page);
}

async function makePairingCode(page: Page, server: SyncServerMock): Promise<void> {
    await openSyncDialog(page);
    await page.locator('#sync-add-device').click();
    const code = await page.locator('#sync-code').textContent();
    server.lastCode = (code ?? '').trim();
    await closeSyncDialog(page);
}

async function enterCode(page: Page, server: SyncServerMock, code: string): Promise<void> {
    await ensureOpen(page, server);
    await openSyncDialog(page);
    await page.locator('#sync-code-input').fill(code);
    await page.locator('#sync-join').click();
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given(/^the app is open on my (laptop|phone) with sync available$/, async ({ page, phone, syncServer }, device: string) => {
    await openWithSync(deviceOf(device, page, phone), syncServer);
});

Given('the app is open on my laptop with sync available at {string}', async ({ page, syncServer }, path: string) => {
    await openWithSync(page, syncServer, path);
});

Given('sync is on on my laptop', async ({ page, syncServer }) => {
    await openWithSync(page, syncServer);
    await turnOnSync(page);
});

Given('my laptop and my phone are synced', async ({ page, phone, syncServer }) => {
    await openWithSync(page, syncServer);
    await turnOnSync(page);
    await makePairingCode(page, syncServer);
    await enterCode(phone, syncServer, syncServer.lastCode);
    await expectSynced(phone);
    await closeSyncDialog(phone);
});

// ============================================================================
// WHEN Steps
// ============================================================================

When(/^I add a trade to the cart on my (laptop|phone)$/, async ({ page, phone, syncServer }, device: string) => {
    const target = deviceOf(device, page, phone);
    await ensureOpen(target, syncServer);
    await target.locator(EMERALD_DIAMOND_ADD).first().click();
});

When(/^I turn on sync on my (laptop|phone)$/, async ({ page, phone }, device: string) => {
    await turnOnSync(deviceOf(device, page, phone));
});

When(/^I make a pairing code on my (laptop|phone)$/, async ({ page, phone, syncServer }, device: string) => {
    await makePairingCode(deviceOf(device, page, phone), syncServer);
});

When(/^I join with that code on my (laptop|phone)$/, async ({ page, phone, syncServer }, device: string) => {
    const target = deviceOf(device, page, phone);
    await enterCode(target, syncServer, syncServer.lastCode);
    await expectSynced(target);
    await closeSyncDialog(target);
});

When('I enter that code on my phone', async ({ phone, syncServer }) => {
    await enterCode(phone, syncServer, syncServer.lastCode);
});

When('I enter the code {string} on my phone', async ({ phone, syncServer }, code: string) => {
    await enterCode(phone, syncServer, code);
});

When('I confirm joining on my phone', async ({ phone }) => {
    await phone.locator('#sync-confirm-join').click();
});

When('I open the pairing link on my phone', async ({ phone, syncServer }) => {
    await openWithSync(phone, syncServer, `#pair=${syncServer.lastCode.replace('-', '')}`);
    // The link opens the dialog itself after the first data load; clicking Sync before then races it
    await expect(phone.locator(SYNC_DIALOG)).toBeVisible();
});

When('I watch {string} on my phone', async ({ phone }, item: string) => {
    await phone.evaluate((name) => { globalThis.__favoritesStore?.add(name); }, item);
});

When('I remove the other device on my laptop', async ({ page }) => {
    await openSyncDialog(page);
    await expect(page.locator('.sync-device')).toHaveCount(2);
    await page.locator('.sync-device .sync-remove').click();
    await expect(page.locator('.sync-device')).toHaveCount(1);
});

When('the game mod joins with a code from my laptop', async ({ page, syncServer }) => {
    await makePairingCode(page, syncServer);
    syncServer.game = await syncServer.pairGame(syncServer.lastCode);
});

When('the game mod marks the first stop collected', async ({ syncServer }) => {
    const { game } = syncServer;
    const key = game ? routeOrder(game)[0] : undefined;
    if (!game || key === undefined) { throw new Error('The game mod has no route'); }
    await game.send({ type: 'ops', id: 1, ops: [{ c: 'progress', k: key, v: true }] });
});

When('the game mod switches the route to {word}', async ({ syncServer }, mode: string) => {
    const { game } = syncServer;
    if (!game) { throw new Error('The game mod is not paired'); }
    await game.send({ type: 'ops', id: 2, ops: [{ c: 'route', k: 'plan', v: { order: routeOrder(game), at: Date.now(), mode, fixed: 0 } }] });
});

When('I choose the {word} route on my laptop', async ({ page }, mode: string) => {
    await page.locator('#open-cart').click();
    await page.locator('#tab-navigate').click();
    await page.locator('#route-mode').getByRole('radio', { name: mode, exact: false }).click();
});

When(String.raw`the game mod reports {string} in the overworld at \({int}, {int})`, async ({ syncServer }, player: string, x: number, z: number) => {
    await syncServer.game?.send({ player, x, z, type: 'presence', y: 64, world: 'overworld' });
});

// ============================================================================
// THEN Steps
// ============================================================================

Then(/^my (laptop|phone)'s cart badge should show (\d+)$/, async ({ page, phone }, device: string, count: unknown) => {
    await expect(deviceOf(device, page, phone).locator('#cart-badge')).toHaveText(String(count));
});

Then('my phone\'s cart should be empty', async ({ phone }) => {
    await expect(phone.locator('#cart-badge')).toBeHidden();
});

Then('my laptop should list {int} devices', async ({ page }, count: number) => {
    await openSyncDialog(page);
    await expect(page.locator('.sync-device')).toHaveCount(count);
});

Then('my laptop\'s watchlist should hold {string}', async ({ page }, item: string) => {
    await expect.poll(() => page.evaluate(name => globalThis.__favoritesStore?.has(name) ?? false, item)).toBe(true);
    await expect(page.locator('#favorites-badge')).toHaveText('1');
});

Then('my phone should ask before replacing {string}', async ({ phone }, what: string) => {
    await expect(phone.locator('.sync-confirm')).toContainText(`Joining replaces ${what}`);
});

Then('my phone should be synced', async ({ phone }) => {
    await expectSynced(phone);
});

Then('my phone should say the code is wrong', async ({ phone }) => {
    await expect(phone.locator('.sync-error')).toContainText('That code is wrong');
});

Then('the address on my phone should have no pairing code', async ({ phone }) => {
    expect(phone.url()).not.toContain('#pair=');
});

Then('my phone should show the message {string}', async ({ phone }, message: string) => {
    await expect(phone.locator('#toast-region .toast', { hasText: message })).toBeVisible();
});

Then('the game mod should see {int} stop(s) on the route', async ({ syncServer }, count: number) => {
    await expect.poll(() => (syncServer.game ? routeOrder(syncServer.game).length : 0)).toBe(count);
});

Then('the game mod should see a {word} route', async ({ syncServer }, mode: string) => {
    await expect.poll(() => (syncServer.game ? routeMode(syncServer.game) : undefined)).toBe(mode);
});

Then('my laptop\'s route should be {word}', async ({ page }, mode: string) => {
    await expect(page.locator('#route-mode').getByRole('radio', { checked: true })).toHaveText(new RegExp(mode, 'iu'));
});

Then('the first stop should be collected on my laptop', async ({ page }) => {
    await page.locator('#open-cart').click();
    await page.locator('#tab-navigate').click();
    await expect(page.locator('#nav-timeline [aria-label="Mark incomplete"]')).toHaveCount(1);
});
