/**
 * Step definitions for navigating with the position the game mod reports
 * through device sync (ADR-045): a scripted mod on the fake sync server
 * reports the player, the map server's player list is the multi-player
 * mock, and time runs on Playwright's clock.
 */
import { expect, type Page } from '@playwright/test';

import { waitForTrades } from '../../tests/helpers/app';
import { type MultiPlayerMock, setupMultiPlayerApiMock } from '../../tests/helpers/player-mocks';
import { type GamePosition, type SyncServerMock } from '../../tests/helpers/sync-server-mock';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import {
    appliedPlayerPosition, appliedPositionHistory, expectMarkerAt, playerLineStart, recordAppliedPositions, runPlayerPolls, startNavigation, TEST_PLAYER,
    waitForPlayerPosition,
} from './helpers/navigation';
import { openWithSync, pairedGame, pairGameClient, turnOnSync } from './helpers/sync';

/** How often the mod checks in while the player stands still (docs/sync-protocol.md) */
const STANDING_STILL_REPORT_MS = 5000;

/** A stop on the navigation map that is ticked off */

/** The ring on the shop the player looks at in the game */
const SELECTOR_LOOK_MARKER = '.nav-look-marker';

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

When(/^the game sends a fast burst of positions (.+)$/u, async ({ syncServer }, list: string) => {
    // Sent without bypassing the server's 250 ms rate limit: faster messages are coalesced to the latest
    const positions = [...list.matchAll(/\((-?\d+), (-?\d+)\)/gu)].map(([, x, z]) => ({ x: Number(x), z: Number(z) }));
    const game = pairedGame(syncServer);
    for (const { x, z } of positions) {
        await game.send({ type: 'presence', player: TEST_PLAYER, x, y: 64, z, world: 'overworld' });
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

When('the game mod loses its connection', ({ page }) => {
    // Its network is gone without a word: the server doesn't notice yet (no
    // close reaches it), so nothing tells the page; the mod just stops reporting,
    // and a later step that stands still in the game has nothing to repeat
    lastReported.delete(page);
});

When('the game closes without saying goodbye', ({ syncServer }) => {
    // The socket closes and the server notices: it tells the page the player is gone
    pairedGame(syncServer).disconnect();
});

When('I leave the server in the game', async ({ syncServer }) => {
    await pairedGame(syncServer).send({ type: 'presence', player: TEST_PLAYER, gone: true });
});

/** The game's `travel` of each way a scenario names */
const TRAVEL_MODES: Readonly<Record<string, string>> = {
    'walking': 'walk',
    'flying with an elytra': 'elytra',
    'in a boat': 'boat',
    'in a minecart': 'minecart',
    'riding a horse': 'horse',
    'swimming': 'swim',
};

/**
 * The game's `travel` for the words of a scenario
 * @param words - E.g. "in a boat"
 * @returns E.g. "boat"
 */
function travelOf(words: string): string {
    const travel = TRAVEL_MODES[words];
    if (!travel) { throw new Error(`No way of travelling called "${words}"`); }
    return travel;
}

/**
 * The position the game reported last, for a report that changes something else
 * @param page - The browser
 * @returns The last report
 */
function lastReport(page: Page): GamePosition {
    const last = lastReported.get(page);
    if (!last) { throw new Error('The game has not reported a position yet'); }
    return last;
}

When(/^the game reports that I am (walking|flying with an elytra|in a boat|in a minecart|riding a horse|swimming)$/u, async ({ page, syncServer }, words: string) => {
    await report(page, syncServer, { ...lastReport(page), travel: travelOf(words), speed: 5 });
});

When('the game reports that I am flying with an elytra at {int} blocks a second', async ({ page, syncServer }, speed: number) => {
    await report(page, syncServer, { ...lastReport(page), speed, travel: 'elytra' });
});

When(String.raw`the game reports that I look at the shop at \({int}, {int}, {int})`, async ({ page, syncServer }, x: number, y: number, z: number) => {
    await report(page, syncServer, { ...lastReport(page), look: { x, y, z, world: 'overworld' } });
});

When('the game reports that I look at no shop', async ({ page, syncServer }) => {
    const { look: _look, ...rest } = lastReport(page);
    await report(page, syncServer, rest);
});

When('I buy the first stop on the navigation map with the keyboard', async ({ page }) => {
    // A stop's marker is a button: Enter ticks it off, as a click does
    const markers = page.locator('.nav-route-marker');
    await expect(markers.first()).toBeAttached();
    const before = await markers.count();
    await markers.first().focus();
    await page.keyboard.press('Enter');
    await expect(markers).toHaveCount(before - 1);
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
    // Selecting a player highlights them and shows where they are under the map
    // The markers move every frame (never stable for a click): press and release on the player itself
    const marker = page.locator(`#map-dialog [data-player="${name}"]:visible`).first();
    await marker.dispatchEvent('pointerdown');
    await marker.dispatchEvent('pointerup');
    await expect(page.locator(`#map-dialog [data-player="${name}"].is-selected`).first()).toBeVisible();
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

Then(/^the navigation should say my position comes from the (game|map server)$/u, async ({ page }, source: string) => {
    await expect(page.locator('#nav-dialog-distance .nav-info-source')).toHaveText(`Position from the ${source}`);
});

/** The marker's way of travelling and its words, for each a scenario names */
const MARKER_TRAVEL: Readonly<Record<string, { travel: string; label: string }>> = {
    'the walking arrow': { travel: 'walk', label: 'Walking' },
    'an elytra': { travel: 'elytra', label: 'Flying with an elytra' },
    'a boat': { travel: 'boat', label: 'In a boat' },
    'a minecart': { travel: 'minecart', label: 'In a minecart' },
    'a horse': { travel: 'horse', label: 'On a horse' },
    'the swimming arrow': { travel: 'swim', label: 'Swimming' },
};

Then(/^the player marker should show (the walking arrow|an elytra|a boat|a minecart|a horse|the swimming arrow)$/u, async ({ page }, how: string) => {
    const expected = MARKER_TRAVEL[how];
    if (!expected) { throw new Error(`No marker called "${how}"`); }
    const dot = page.locator(`.nav-player-marker[data-travel="${expected.travel}"] .nav-player-dot`);
    await expect(dot).toHaveAttribute('aria-label', expected.label);
    await expect(dot.locator('svg.icon')).toBeVisible();
});

Then('that shop should be highlighted on the navigation map', async ({ page }) => {
    await expect(page.locator(SELECTOR_LOOK_MARKER)).toHaveCount(1);
    await expectMarkerAt(page, { markerClass: 'nav-look-marker', x: 100, z: 200 });
});

Then('its tooltip should list that shop\'s trades', async ({ page }) => {
    // The trades of the Overworld Shop at (100, 64, 200), as the table lists them
    const rows = page.locator('.trade-row[data-x="100"][data-y="64"][data-z="200"]:not([data-world*="nether" i])');
    const names = await rows.locator('.result-name .name-text').allTextContents();
    expect(names.length).toBeGreaterThan(0);
    const tooltip = page.locator('.nav-look-tooltip');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Overworld Shop');
    for (const name of new Set(names)) { await expect(tooltip).toContainText(name); }
});

Then('no shop should be highlighted on the navigation map', async ({ page }) => {
    await expect(page.locator(SELECTOR_LOOK_MARKER)).toHaveCount(0);
    await expect(page.locator('.nav-look-tooltip')).toHaveCount(0);
});
