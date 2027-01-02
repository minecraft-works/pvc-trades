/**
 * Shared helpers for device sync scenarios (ADR-045): opening the app with a
 * sync server, the Sync dialog, turning sync on and pairing devices and the
 * scripted game mod.
 */
import { expect, type Page } from '@playwright/test';

import { waitForTrades } from '../../../tests/helpers/app';
import { SYNC_URL } from '../../../tests/helpers/endpoints';
import type { FakeGameClient, SyncServerMock } from '../../../tests/helpers/sync-server-mock';
import { mockConfigRoute } from '../../../tests/helpers/test-config';
import { setupMultiWorldDataMock } from '../../../tests/helpers/tile-map-mocks';

const SYNC_DIALOG = '#sync-dialog';

/**
 * The page of a device
 * @param device - "laptop" or "phone"
 * @param page - The laptop
 * @param phone - The phone
 * @returns Its page
 */
export function deviceOf(device: string, page: Page, phone: Page): Page {
    return device === 'phone' ? phone : page;
}

/**
 * Open the app with a sync server in the config
 * @param page - Device
 * @param server - The shared sync server
 * @param path - Query or fragment to open it with
 */
export async function openWithSync(page: Page, server: SyncServerMock, path = ''): Promise<void> {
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
export async function ensureOpen(page: Page, server: SyncServerMock): Promise<void> {
    if (page.url() === 'about:blank') { await openWithSync(page, server); }
}

/**
 * Open the Sync dialog, unless it is open
 * @param page - Device
 */
export async function openSyncDialog(page: Page): Promise<void> {
    if (await page.locator(SYNC_DIALOG).isVisible()) { return; }
    await page.locator('#open-sync').click();
    await expect(page.locator(SYNC_DIALOG)).toBeVisible();
}

/**
 * Close the Sync dialog, if it is open
 * @param page - Device
 */
export async function closeSyncDialog(page: Page): Promise<void> {
    if (!await page.locator(SYNC_DIALOG).isVisible()) { return; }
    await page.keyboard.press('Escape');
    await expect(page.locator(SYNC_DIALOG)).toBeHidden();
}

/**
 * Expect the Sync dialog to say the device is synced
 * @param page - Device
 */
export async function expectSynced(page: Page): Promise<void> {
    await openSyncDialog(page);
    await expect(page.locator('#sync-status')).toHaveText('Synced');
}

/**
 * Turn sync on in the Sync dialog and wait until the device is synced
 * @param page - Device
 */
export async function turnOnSync(page: Page): Promise<void> {
    await openSyncDialog(page);
    await page.locator('#sync-turn-on').click();
    await expectSynced(page);
    await closeSyncDialog(page);
}

/**
 * Make a pairing code in the Sync dialog and remember it on the server mock
 * @param page - Device
 * @param server - The shared sync server
 */
export async function makePairingCode(page: Page, server: SyncServerMock): Promise<void> {
    await openSyncDialog(page);
    await page.locator('#sync-add-device').click();
    const code = await page.locator('#sync-code').textContent();
    server.lastCode = (code ?? '').trim();
    await closeSyncDialog(page);
}

/**
 * Type a pairing code in the Sync dialog and join with it
 * @param page - Device
 * @param server - The shared sync server
 * @param code - Pairing code
 */
export async function enterCode(page: Page, server: SyncServerMock, code: string): Promise<void> {
    await ensureOpen(page, server);
    await openSyncDialog(page);
    await page.locator('#sync-code-input').fill(code);
    await page.locator('#sync-join').click();
}

/**
 * Pair the scripted game mod with a code made on a device
 * @param page - Device that makes the code
 * @param server - The shared sync server
 * @returns The mod
 */
export async function pairGameClient(page: Page, server: SyncServerMock): Promise<FakeGameClient> {
    await makePairingCode(page, server);
    const game = await server.pairGame(server.lastCode);
    server.game = game;
    return game;
}

/**
 * The paired game mod
 * @param server - The shared sync server
 * @returns The mod; throws when no scenario step paired it
 */
export function pairedGame(server: SyncServerMock): FakeGameClient {
    if (!server.game) { throw new Error('The game mod is not paired'); }
    return server.game;
}
