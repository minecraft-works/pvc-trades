/**
 * Step definitions for navigating with the position the game mod reports
 * through device sync (ADR-045): a scripted mod on the fake sync server
 * reports the player, the map server's player list is the multi-player
 * mock, and time runs on Playwright's clock.
 */
import { expect, type Page } from '@playwright/test';

import { waitForTrades } from '../../tests/helpers/app';
import { type MultiPlayerMock, setupMultiPlayerApiMock } from '../../tests/helpers/player-mocks';
import type { GamePosition, SyncServerMock } from '../../tests/helpers/sync-server-mock';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import {
    appliedPlayerPosition, appliedPositionHistory, playerLineStart, recordAppliedPositions, runPlayerPolls, startNavigation, TEST_PLAYER, waitForPlayerPosition,
} from './helpers/navigation';
import { openWithSync, pairedGame, pairGameClient, turnOnSync } from './helpers/sync';

/** How often the mod checks in while the player stands still (docs/sync-protocol.md) */
const STANDING_STILL_REPORT_MS = 5000;

/** Minecraft yaw of a player looking west */
const YAW_WEST = 90;

/** The last position the game reported, per page */
const lastReported = new WeakMap<Page, GamePosition>();

/** The navigation map's zoom just before the game's last report, per page */
const zoomBeforeReport = new WeakMap<Page, number>();

/** The positions a scenario reported in a row, per page */
const reportedInARow = new WeakMap<Page, { x: number; z: number }[]>();

/**
 * Report a position as the game mod and wait until the page has it. The mod
 * reports again until it arrives, as the real one does every 5 s and when a
 * page starts listening (a page that just loaded may not listen yet).
 * @param page - The browser
 * @param server - The sync server the mod is paired with
 * @param position - Where the game says the player is
 */
async function report(page: Page, server: SyncServerMock, position: Omit<GamePosition, 'player'>): Promise<void> {
    const game = pairedGame(server);
    const reported = { player: TEST_PLAYER, ...position };
    const zoom = await page.evaluate(() => globalThis.__navMap?.getZoom());
    if (zoom !== undefined) { zoomBeforeReport.set(page, zoom); }
    const count = (): Promise<number> => page.evaluate(() => globalThis.__reportedPositions ?? 0);
    await expect(async () => {
        const before = await count();
        await game.reportPosition(reported);
        await expect.poll(count, { timeout: 1000 }).toBeGreaterThan(before);
    }, 'the page received the reported position').toPass();
    lastReported.set(page, reported);
}

/**
 * Show or hide the player on the map server's list
 * @param mapServer - The map server's players
 * @param position - Where it shows the player; undefined hides them
 * @param position.x - Block x
 * @param position.z - Block z
 */
function showOnMapServer(mapServer: MultiPlayerMock, position?: { x: number; z: number }): void {
    const others = mapServer.players.filter(player => player.name !== TEST_PLAYER);
    mapServer.players.splice(0, mapServer.players.length, ...others);
    if (position) { mapServer.addPlayer(TEST_PLAYER, position.x, position.z, 'World'); }
}

/**
 * Start navigation with the game reporting the player
 * @param page - The browser
 * @param server - The sync server
 * @param options - Player name and the reported position
 * @param options.name - Player name
 * @param options.position - Reported position
 */
async function navigateWithGame(page: Page, server: SyncServerMock, options: { name: string; position: Omit<GamePosition, 'player'> }): Promise<void> {
    await report(page, server, options.position);
    await startNavigation(page, options.name);
    await waitForPlayerPosition(page, options.position);
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the app is loaded with shops in overworld and nether, device sync and a controllable clock', async ({ page, multiPlayerMock, syncServer }) => {
    await page.clock.install();
    await setupMultiPlayerApiMock(page, multiPlayerMock);
    await setupColoredTileMocks(page);
    await openWithSync(page, syncServer);
});

Given('the game mod is synced with this browser', async ({ page, syncServer }) => {
    await turnOnSync(page);
    await pairGameClient(page, syncServer);
    await recordAppliedPositions(page);
});

Given(String.raw`I am navigating as {string} with the game reporting me at \({int}, {int})`, async ({ page, syncServer }, name: string, x: number, z: number) => {
    await navigateWithGame(page, syncServer, { name, position: { x, y: 64, z, world: 'overworld' } });
});

Given(String.raw`I am navigating as {string} with the game reporting me at \({int}, {int}, {int})`, async ({ page, syncServer }, name: string, x: number, y: number, z: number) => {
    await navigateWithGame(page, syncServer, { name, position: { x, y, z, world: 'overworld' } });
});

Given(String.raw`I stand still in the game in the overworld at \({int}, {int})`, async ({ page, syncServer }, x: number, z: number) => {
    await report(page, syncServer, { x, y: 64, z, world: 'overworld' });
});

Given('the map server does not show me', async ({ multiPlayerMock }) => {
    showOnMapServer(multiPlayerMock);
});

Given('I open the app at {string}', async ({ page }, path: string) => {
    await page.goto(`./${path}`);
    await waitForTrades(page);
});

// ============================================================================
// WHEN Steps
// ============================================================================

When(String.raw`the map server shows me in the overworld at \({int}, {int})`, async ({ multiPlayerMock }, x: number, z: number) => {
    showOnMapServer(multiPlayerMock, { x, z });
});

When(String.raw`the game reports me in the overworld at \({int}, {int})`, async ({ page, syncServer }, x: number, z: number) => {
    await report(page, syncServer, { x, y: 64, z, world: 'overworld' });
});

When(String.raw`the game reports me in the overworld at \({int}, {int}, {int})`, async ({ page, syncServer }, x: number, y: number, z: number) => {
    await report(page, syncServer, { x, y, z, world: 'overworld' });
});

When(String.raw`the game reports me in the nether at \({int}, {int})`, async ({ page, syncServer }, x: number, z: number) => {
    await report(page, syncServer, { x, y: 64, z, world: 'the_nether' });
});

When('the game reports that I look west', async ({ page, syncServer }) => {
    const last = lastReported.get(page);
    if (!last) { throw new Error('The game has not reported a position yet'); }
    await report(page, syncServer, { ...last, yaw: YAW_WEST });
});

When(/^the game reports me at (.+) within one second$/u, async ({ page, syncServer }, list: string) => {
    // "(4, 0), (8, 0) and (12, 0)"
    const positions = [...list.matchAll(/\((-?\d+), (-?\d+)\)/gu)].map(([, x, z]) => ({ x: Number(x), z: Number(z) }));
    reportedInARow.set(page, positions);
    const game = pairedGame(syncServer);
    // One after the other, without waiting for the page: the socket keeps them in order
    for (const { x, z } of positions) {
        await game.reportPosition({ player: TEST_PLAYER, x, y: 64, z, world: 'overworld' });
    }
});

When('I stand still in the game for {int} seconds', async ({ page, syncServer }, seconds: number) => {
    const last = lastReported.get(page);
    if (!last) { throw new Error('The game has not reported a position yet'); }
    for (let elapsed = 0; elapsed < seconds * 1000; elapsed += STANDING_STILL_REPORT_MS) {
        await page.clock.runFor(STANDING_STILL_REPORT_MS);
        await report(page, syncServer, last);
    }
});

When('the game mod loses its connection', ({ syncServer }) => {
    pairedGame(syncServer).disconnect();
});

// ============================================================================
// THEN Steps
// ============================================================================

Then(String.raw`the player marker should stay at \({int}, {int})`, async ({ page }, x: number, z: number) => {
    // The map server has answered since, and only the game's position was ever applied
    await runPlayerPolls(page, 2);
    expect(await appliedPlayerPosition(page)).toMatchObject({ x, z });
    const history = await appliedPositionHistory(page);
    const applied = new Set(history.map(position => `${position.x}, ${position.z}`));
    expect(applied).toEqual(new Set([`${x}, ${z}`]));
});

Then('the map server\'s position should not have been shown', async ({ page, multiPlayerMock }) => {
    const shown = multiPlayerMock.getPlayer(TEST_PLAYER)?.position;
    if (!shown) { throw new Error('The map server does not show the player'); }
    await runPlayerPolls(page, 1);
    expect(await appliedPositionHistory(page)).not.toContainEqual({ x: shown.x, z: shown.z });
});

Then('the player marker should pass through each of them in order', async ({ page }) => {
    const sent = reportedInARow.get(page) ?? [];
    const isSent = (position: { x: number; z: number }): boolean => sent.some(({ x, z }) => x === position.x && z === position.z);
    await expect.poll(async () => {
        const history = await appliedPositionHistory(page);
        return history.filter(position => isSent(position));
    }, { message: 'positions applied in the order sent' })
        .toEqual(sent);
});

Then(String.raw`the map should show the player {string} at \({int}, {int})`, async ({ page }, name: string, x: number, z: number) => {
    // Selecting a player names them and shows where they are under the map
    // The markers move every frame (never stable for a click) and may sit under a shop's: press and release on the player itself
    const marker = page.locator(`#map-dialog [data-player="${name}"]:visible`).first();
    await marker.dispatchEvent('pointerdown');
    await marker.dispatchEvent('pointerup');
    await expect(page.locator('#map-shop-info .map-shop-name')).toHaveText(name);
    await expect(page.locator('#map-coords')).toHaveText(new RegExp(String.raw`: ${x}, -?\d+, ${z}$`, 'u'));
});

Then(String.raw`the dotted line should start at \({int}, {int})`, async ({ page }, x: number, z: number) => {
    await expect.poll(() => playerLineStart(page), { message: 'start of the line to the next stop' }).toEqual({ x, z });
});

Then('the navigation map should zoom out', async ({ page }) => {
    const before = zoomBeforeReport.get(page);
    if (before === undefined) { throw new Error('No navigation map zoom before the report'); }
    await expect.poll(() => page.evaluate(() => globalThis.__navMap?.getZoom()), { message: 'navigation map zoom' }).toBeLessThan(before);
});
