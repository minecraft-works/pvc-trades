/**
 * Step definitions for device sync (ADR-045): a laptop (the `page` fixture),
 * a phone (a second browser context) and a scripted game mod, sharing a fake
 * sync server that runs the real Worker code.
 */
import { expect, type Page } from '@playwright/test';

import { routeMode, routeOrder } from '../../tests/helpers/sync-server-mock';
import { Given, Then, When } from './fixtures';
import { cartLineCount } from './helpers/bought';
import { addTradeToCart } from './helpers/navigation';
import {
    closeSyncDialog, ensureOpen, enterCode, expectSynced, makePairingCode, openSyncDialog, openWithSync, pairedGame, pairGameClient, turnOnSync,
} from './helpers/sync';

const EMERALD_DIAMOND_ADD = '.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]';

/**
 * Show the cart's Route tab on a device
 * @param page - The device
 */
async function showRouteTab(page: Page): Promise<void> {
    if (!await page.locator('#cart-dialog[open]').isVisible()) { await page.locator('#open-cart').click(); }
    await page.locator('#tab-navigate').click();
}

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
    await expect(phone.locator('#sync-dialog')).toBeVisible();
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
    await pairGameClient(page, syncServer);
});

When('the game mod marks the first stop collected', async ({ syncServer }) => {
    const { game } = syncServer;
    const key = game ? routeOrder(game)[0] : undefined;
    if (!game || key === undefined) { throw new Error('The game mod has no route'); }
    await game.send({ type: 'ops', id: 1, ops: [{ c: 'progress', k: key, v: true }] });
});

When('the game mod switches the route to {word}', async ({ syncServer }, mode: string) => {
    const game = pairedGame(syncServer);
    await game.send({ type: 'ops', id: 2, ops: [{ c: 'route', k: 'plan', v: { order: routeOrder(game), at: Date.now(), mode, fixed: 0 } }] });
});

When(/^I choose the (dynamic|static) route on my (laptop|phone)$/u, async ({ page, phone }, mode: string, device: string) => {
    const target = deviceOf(device, page, phone);
    await showRouteTab(target);
    await target.locator('#route-mode').getByRole('radio', { name: mode, exact: false }).click();
});

When('I add the {string} trade to the cart on my laptop', async ({ page, syncServer }, item: string) => {
    await ensureOpen(page, syncServer);
    await addTradeToCart(page, item);
});

When('the game mod reverses the route and makes it static', async ({ syncServer }) => {
    const game = pairedGame(syncServer);
    await game.send({ type: 'ops', id: 3, ops: [{ c: 'route', k: 'plan', v: { order: routeOrder(game).toReversed(), at: Date.now(), mode: 'static', fixed: 0 } }] });
});

When(String.raw`the game mod reports {string} in the overworld at \({int}, {int})`, async ({ syncServer }, player: string, x: number, z: number) => {
    await pairedGame(syncServer).reportPosition({ player, x, z, y: 64, world: 'overworld' });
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

Then(/^my (laptop|phone) should list (\d+) devices$/u, async ({ page, phone }, device: string, count: string) => {
    const target = deviceOf(device, page, phone);
    await openSyncDialog(target);
    await expect(target.locator('.sync-device')).toHaveCount(Number(count));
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

Then(/^my (laptop|phone)'s route should be (dynamic|static)$/u, async ({ page, phone }, device: string, mode: string) => {
    const target = deviceOf(device, page, phone);
    await showRouteTab(target);
    await expect(target.locator('#route-mode').getByRole('radio', { checked: true })).toHaveText(new RegExp(mode, 'iu'));
});

Then('my laptop\'s route should visit {string} first', async ({ page }, item: string) => {
    await showRouteTab(page);
    await expect(page.locator('#nav-timeline .stop-text .trade-get').first()).toContainText(item);
});

Then('the stop is bought: off the cart on my laptop and in the game', async ({ page, syncServer }) => {
    await expect.poll(() => cartLineCount(page)).toBe(0);
    // The server told the game too: after its ack, the cart entry and the tick are gone
    const told = () => (syncServer.game?.messages() ?? []).some(message => message.type === 'changes'
        && message.entries.some(entry => entry.c === 'cart' && entry.v === undefined));
    await expect.poll(told).toBe(true);
});
