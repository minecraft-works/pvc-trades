/**
 * Step definitions for shop map player marker scenarios
 * Tests that player markers are correctly filtered by world
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { type MultiPlayerMock, setupMultiPlayerApiMock } from '../../tests/helpers/player-mocks';
import { Given, Then,When } from './fixtures';
import { waitForAnimationFrames } from './helpers/page';

// Selectors
const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_MAP_DIALOG = '#map-dialog';
const SELECTOR_PLAYER_MARKER = '.leaflet-player-marker';
const SELECTOR_EDGE_MARKER = '.player-edge-marker';

Given('there are players in both worlds', async ({ multiPlayerMock }) => {
    // Initial setup - players will be added by specific steps
    // This just acknowledges the background setup
    multiPlayerMock.clear();
});

Given(String.raw`there is a player {string} in the overworld at \({int}, {int}\)`, async ({ multiPlayerMock }, name: string, x: number, z: number) => {
    multiPlayerMock.addPlayer(name, x, z, 'World');
});

Given(String.raw`there is a player {string} in the nether at \({int}, {int}\)`, async ({ multiPlayerMock }, name: string, x: number, z: number) => {
    multiPlayerMock.addPlayer(name, x, z, 'World_nether');
});

Given('there are no players in the nether', async ({ multiPlayerMock }) => {
    // Filter out nether players
    const overworldPlayers = multiPlayerMock.players.filter(p => p.world === 'World');
    multiPlayerMock.clear();
    for (const player of overworldPlayers) {
        multiPlayerMock.addPlayer(player.name, player.position.x, player.position.z, 'World');
    }
});

/** Rows of overworld and Nether shops, by the world on the row */
const WORLD_ROW_SELECTORS = {
    overworld: `${SELECTOR_TRADE_ROW}:not([data-world*="nether" i], [data-world*="end" i])`,
    nether: `${SELECTOR_TRADE_ROW}[data-world*="nether" i]`,
} as const;

/**
 * Open the map (the results map, on that shop) from the distance cell of the first shop in a world,
 * and wait until the player positions it fetched have been drawn.
 * @param page
 * @param multiPlayerMock
 * @param world - The world of the shop
 */
async function openShopMapForWorld(page: Page, multiPlayerMock: MultiPlayerMock, world: keyof typeof WORLD_ROW_SELECTORS): Promise<void> {
    await setupMultiPlayerApiMock(page, multiPlayerMock);

    const row = page.locator(WORLD_ROW_SELECTORS[world]).first();
    await row.locator('.distance').click();
    await expect(page.locator(SELECTOR_MAP_DIALOG)).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
    await waitForAnimationFrames(page);
}

When('I click on the distance cell of an overworld shop', async ({ page, multiPlayerMock }) => {
    await openShopMapForWorld(page, multiPlayerMock, 'overworld');
});

When('I click on the distance cell of a nether shop', async ({ page, multiPlayerMock }) => {
    await openShopMapForWorld(page, multiPlayerMock, 'nether');
});

When(String.raw`I click on the distance cell of an overworld shop at \({int}, {int}\)`, async ({ page, multiPlayerMock }, _x: number, _z: number) => {
    await openShopMapForWorld(page, multiPlayerMock, 'overworld');
});

Then('the map should show player marker for {string}', async ({ page }, playerName: string) => {
    // Markers are kept while hidden, so check for a visible one (on the map or on its edge)
    const marker = page.locator(`${SELECTOR_PLAYER_MARKER}:visible, ${SELECTOR_EDGE_MARKER}:visible`).filter({ hasText: playerName });
    await expect(marker, `Expected to find marker for player "${playerName}"`).toHaveCount(1);
});

Then('the map should not show player marker for {string}', async ({ page }, playerName: string) => {
    // Check that no marker exists for this player
    const mapMarker = page.locator(SELECTOR_PLAYER_MARKER).filter({ hasText: playerName });
    const edgeMarker = page.locator(SELECTOR_EDGE_MARKER).filter({ hasText: playerName });
    
    await expect(mapMarker).toHaveCount(0);
    await expect(edgeMarker).toHaveCount(0);
});

Then('the map should show player markers for {string}, {string}, and {string}', async ({ page }, player1: string, player2: string, player3: string) => {
    const dialog = page.locator(SELECTOR_MAP_DIALOG);
    
    for (const playerName of [player1, player2, player3]) {
        const marker = dialog.locator(`${SELECTOR_PLAYER_MARKER}:visible, ${SELECTOR_EDGE_MARKER}:visible`).filter({ hasText: playerName });
        await expect(marker, `Expected to find marker for player "${playerName}"`).toHaveCount(1);
    }
});

Then('the map should show no player markers', async ({ page }) => {
    const dialog = page.locator(SELECTOR_MAP_DIALOG);
    
    // No map markers and no edge markers
    await expect(dialog.locator(SELECTOR_PLAYER_MARKER)).toHaveCount(0);
    await expect(dialog.locator(SELECTOR_EDGE_MARKER)).toHaveCount(0);
});

Then('there should be an edge marker pointing toward {string}', async ({ page }, playerName: string) => {
    // Player is far away, so should have an edge marker
    const edgeMarker = page.locator(SELECTOR_EDGE_MARKER).filter({ hasText: playerName });
    await expect(edgeMarker).toBeVisible();
});

Then('the edge marker of {string} is a faint grey', async ({ page }, playerName: string) => {
    // The shops are the point: rim markers are neutral and faded, not the live navigation's orange
    const marker = page.locator(`${SELECTOR_EDGE_MARKER}[data-player="${playerName}"]`);
    await expect(marker).toHaveCSS('opacity', '0.5');
    const colour = await marker.evaluate(element => getComputedStyle(element).backgroundColor);
    const channels = (colour.match(/\d+/g) ?? []).slice(0, 3).map(Number);
    expect(Math.max(...channels) - Math.min(...channels), `${colour} is grey`).toBeLessThan(30);
    await expect(marker.locator('.player-name')).toBeVisible();
});

When('I click the edge marker of {string}', async ({ page }, playerName: string) => {
    await page.locator(`${SELECTOR_EDGE_MARKER}[data-player="${playerName}"]`).click();
});

Then('{string} should be on the map instead of on its edge', async ({ page }, playerName: string) => {
    await expect(page.locator(`${SELECTOR_PLAYER_MARKER}[data-player="${playerName}"]`)).toBeVisible();
    await expect(page.locator(`${SELECTOR_EDGE_MARKER}[data-player="${playerName}"]`)).toBeHidden();
});

Then('the map should show the player {string}', async ({ page }, playerName: string) => {
    const info = page.locator('#map-shop-info');
    await expect(info.locator('.map-shop-owner')).toHaveText('Player');
    await expect(info.locator('.map-shop-name')).toHaveText(playerName);
});

Then('the selected shop circle should be hidden', async ({ page }) => {
    await expect(page.locator('.leaflet-pin-marker')).toHaveCSS('opacity', '0');
});

Then('there should be no trades button on the map', async ({ page }) => {
    await expect(page.locator('#map-shop-info .map-shop-trades-btn')).toHaveCount(0);
});

Given('there is a player {string} standing at the first overworld shop', async ({ page, multiPlayerMock }, name: string) => {
    const row = page.locator(WORLD_ROW_SELECTORS.overworld).first();
    const place = await row.evaluate(element => ({ x: Number((element as HTMLElement).dataset['x']), z: Number((element as HTMLElement).dataset['z']) }));
    multiPlayerMock.addPlayer(name, place.x, place.z, 'World');
});

When('I show the first overworld shop of my route on the map', async ({ page, multiPlayerMock }) => {
    // A route stop opens the map of its shop alone
    await setupMultiPlayerApiMock(page, multiPlayerMock);
    await page.locator(WORLD_ROW_SELECTORS.overworld).first().locator('.add-to-cart-btn').click();
    await page.locator('#open-cart').click();
    await page.locator('#tab-navigate').click();
    await page.locator('.timeline-content').first().click();
    await expect(page.locator(SELECTOR_MAP_DIALOG)).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean((globalThis as unknown as { __leafletMap?: unknown }).__leafletMap))).toBe(true);
    await waitForAnimationFrames(page);
});
When('I click the player {string} on the map', async ({ page }, name: string) => {
    // A real click where the player's dot is drawn: whatever is on top there gets it
    const marker = page.locator(`${SELECTOR_PLAYER_MARKER}[data-player="${name}"]`);
    await expect(marker).toBeVisible();
    await waitForAnimationFrames(page);
    const box = await marker.boundingBox();
    if (!box) { throw new Error(`${name} is not on the map`); }
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
});
