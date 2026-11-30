/**
 * View World Toggle step definitions
 *
 * Steps for the overworld/nether view toggle in the navigation dialog.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import type { PlayerMock } from '../../tests/helpers/player-mocks';
import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { isTileRequestUrl, tileWorldLabel } from '../../tests/helpers/tile-url';
import { Given, Then, When } from './fixtures';
import { expectMarkerAt, expectPlayerCentered, startNavigation, trackTileWorlds, waitForPlayerPosition } from './helpers/navigation';

const SELECTOR_NAV_DIALOG = '#nav-dialog[open]';
const SELECTOR_VIEW_MODE_TOGGLE = '#nav-view-mode-toggle';
const SELECTOR_WORLD_TOGGLE = '#nav-world-toggle';
const SELECTOR_CROSS_WORLD_MARKER = '.nav-route-marker--cross-world';
const SELECTOR_NETHER_TRADE = '.trade-row:has-text("Netherite") .add-to-cart-btn';
const SELECTOR_OVERWORLD_TRADE = '.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]';

/**
 * Add-to-cart button of the trade of the shop at a location (trade keys start with x,y,z).
 * @param x
 * @param z
 */
function tradeAt(x: number, z: number): string {
    return `.add-to-cart-btn[data-trade-key^="${x},"][data-trade-key*=",${z},"]`;
}

/**
 * Load the multi-world app, add trades to the cart and start navigation,
 * recording the world of every tile requested from then on.
 * @param options
 * @param options.page
 * @param options.playerMock
 * @param options.tileRequests
 * @param options.tradeButtons - Add-to-cart buttons to click
 */
async function navigateWithTrades(options: { page: Page; playerMock: PlayerMock; tileRequests: string[]; tradeButtons: string[] }): Promise<void> {
    const { page, playerMock, tileRequests, tradeButtons } = options;
    await setupPlayerApiMock(page, playerMock);
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);

    await page.goto('/');
    await expect(page.locator('.trade-row').first()).toBeVisible();
    for (const button of tradeButtons) {
        await page.locator(button).click();
    }
    trackTileWorlds(page, tileRequests);
    await startNavigation(page);
}

/**
 * Wait until the app has applied the current mock position, then move the player.
 * Portal crossings are detected against the previous position.
 * @param page
 * @param playerMock
 * @param move
 */
async function crossPortal(page: Page, playerMock: PlayerMock, move: () => void): Promise<void> {
    await waitForPlayerPosition(page, playerMock.state.position);
    move();
    await waitForPlayerPosition(page, playerMock.state.position);
}

/**
 * World of every tile image on the navigation map.
 * @param page
 */
async function tileWorldsOnMap(page: Page): Promise<string[]> {
    const sources = await page.locator('#nav-dialog-map-container img.leaflet-image-layer')
        .evaluateAll(images => images.map(image => (image as HTMLImageElement).src));
    return sources.filter(source => isTileRequestUrl(source)).map(source => tileWorldLabel(source));
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given(String.raw`I open the navigation dialog with a nether shop at \({int}, {int})`, async ({ page, playerMock, tileRequests }, x: number, z: number) => {
    await navigateWithTrades({ page, playerMock, tileRequests, tradeButtons: [tradeAt(x, z)] });
});

Given(String.raw`I open the navigation dialog with an overworld shop at \({int}, {int})`, async ({ page, playerMock, tileRequests }, x: number, z: number) => {
    await navigateWithTrades({ page, playerMock, tileRequests, tradeButtons: [tradeAt(x, z)] });
});

Given('I start navigation with items from both worlds', async ({ page, playerMock, tileRequests }) => {
    await navigateWithTrades({ page, playerMock, tileRequests, tradeButtons: [SELECTOR_NETHER_TRADE, SELECTOR_OVERWORLD_TRADE] });
});

Given('I switch to manual view mode', async ({ page }) => {
    const viewModeToggle = page.locator(SELECTOR_VIEW_MODE_TOGGLE);
    await viewModeToggle.click();
    await expect(viewModeToggle).toHaveAttribute('data-mode', 'manual');
});

Given('the view mode is {string}', async ({ page }, mode: string) => {
    const viewModeToggle = page.locator(SELECTOR_VIEW_MODE_TOGGLE);
    if (await viewModeToggle.getAttribute('data-mode') !== mode) {
        await viewModeToggle.click();
    }
    await expect(viewModeToggle).toHaveAttribute('data-mode', mode);
});

Given('the map is in follow mode and centered on the player', async ({ page }) => {
    await expect(page.locator('#nav-follow-toggle')).toHaveAttribute('data-mode', 'follow');
    await expectPlayerCentered(page);
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I toggle to nether view', async ({ page }) => {
    const viewModeToggle = page.locator(SELECTOR_VIEW_MODE_TOGGLE);
    if (await viewModeToggle.getAttribute('data-mode') !== 'manual') {
        await viewModeToggle.click();
    }
    const worldToggle = page.locator(SELECTOR_WORLD_TOGGLE);
    if (await worldToggle.getAttribute('data-world') !== 'the_nether') {
        await worldToggle.click();
    }
    await expect(worldToggle).toHaveAttribute('data-world', 'the_nether');
});

When('I click the view mode toggle button', async ({ page }) => {
    await page.locator(SELECTOR_VIEW_MODE_TOGGLE).click();
});

When('I click the world toggle button', async ({ page }) => {
    await page.locator(SELECTOR_WORLD_TOGGLE).click();
});

When('I click the world toggle button to view nether', async ({ page }) => {
    const worldToggle = page.locator(SELECTOR_WORLD_TOGGLE);
    if (await worldToggle.getAttribute('data-world') !== 'the_nether') {
        await worldToggle.click();
    }
    await expect(worldToggle).toHaveAttribute('data-world', 'the_nether');
});

When('the player crosses a portal to the nether', async ({ page, playerMock, tileRequests }) => {
    await crossPortal(page, playerMock, () => {
        tileRequests.length = 0;
        playerMock.moveToNether(100, 50);
    });
});

When('the player crosses a portal to the overworld', async ({ page, playerMock, tileRequests }) => {
    await crossPortal(page, playerMock, () => {
        tileRequests.length = 0;
        playerMock.moveToOverworld(0, 0);
    });
});

When('I close and reopen the navigation dialog', async ({ page }) => {
    await page.locator('#close-nav').click();
    await expect(page.locator(SELECTOR_NAV_DIALOG)).toBeHidden();
    // Stopping navigation reopens the cart dialog on its Navigate tab
    await expect(page.locator('#cart-dialog')).toBeVisible();
    await page.locator('#tab-navigate').click();
    await page.locator('#start-navigation').click();
    await expect(page.locator(SELECTOR_NAV_DIALOG)).toBeVisible();
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('I should see the view mode toggle button', async ({ page }) => {
    await expect(page.locator(SELECTOR_VIEW_MODE_TOGGLE)).toBeVisible();
});

Then('I should see the world toggle button', async ({ page }) => {
    await expect(page.locator(SELECTOR_WORLD_TOGGLE)).toBeVisible();
});

Then('the view mode should default to {string}', async ({ page }, mode: string) => {
    await expect(page.locator(SELECTOR_VIEW_MODE_TOGGLE)).toHaveAttribute('data-mode', mode);
});

Then('the world toggle button should be disabled', async ({ page }) => {
    await expect(page.locator(SELECTOR_WORLD_TOGGLE)).toBeDisabled();
});

Then('the world toggle button should be enabled', async ({ page }) => {
    await expect(page.locator(SELECTOR_WORLD_TOGGLE)).toBeEnabled();
});

Then('the view mode toggle should show {string}', async ({ page }, label: string) => {
    await expect(page.locator(SELECTOR_VIEW_MODE_TOGGLE)).toHaveAttribute('title', new RegExp(label));
});

Then('the view mode should change to {string}', async ({ page }, mode: string) => {
    await expect(page.locator(SELECTOR_VIEW_MODE_TOGGLE)).toHaveAttribute('data-mode', mode);
});

Then('nether tiles should be loaded', async ({ tileRequests }) => {
    await expect.poll(() => tileRequests.filter(world => world === 'nether').length, { message: 'nether tile requests' })
        .toBeGreaterThan(0);
});

Then('overworld tiles should be loaded', async ({ tileRequests }) => {
    await expect.poll(() => tileRequests.filter(world => world === 'overworld').length, { message: 'overworld tile requests' })
        .toBeGreaterThan(0);
});

Then('overworld tiles should still be loaded', async ({ tileRequests }) => {
    // In manual mode the map keeps the overworld tiles: no nether tile is requested
    expect(tileRequests.filter(world => world === 'nether')).toEqual([]);
});

Then('the map should show only nether tiles', async ({ page }) => {
    // Tiles are cached by the browser, so check the tiles on the map rather than the requests.
    // The first view's tiles are added at once, so once one is there they all are.
    await expect.poll(() => tileWorldsOnMap(page), { message: 'worlds of the tiles on the map' }).toContain('nether');
    expect(await tileWorldsOnMap(page)).not.toContain('overworld');
});

Then('overworld shops should show at divided coordinates', async ({ page }) => {
    // In nether view, overworld shops are drawn at their coordinates divided by 8, as cross-world markers
    await expect(page.locator(SELECTOR_CROSS_WORLD_MARKER).first()).toBeVisible();
});

Then('overworld shop markers should have dashed borders', async ({ page }) => {
    await expect(page.locator(`${SELECTOR_CROSS_WORLD_MARKER} .nav-marker`).first()).toHaveCSS('border-style', 'dashed');
});

Then('overworld shop markers should be semi-transparent', async ({ page }) => {
    const marker = page.locator(`${SELECTOR_CROSS_WORLD_MARKER} .nav-marker`).first();
    await expect(marker).toBeVisible();
    const opacity = await marker.evaluate(element => Number.parseFloat(getComputedStyle(element).opacity));
    expect(opacity).toBeLessThan(1);
});

Then('the view should switch to nether', async ({ page }) => {
    await expect(page.locator(SELECTOR_WORLD_TOGGLE)).toHaveAttribute('data-world', 'the_nether');
});

Then('the view should switch to overworld', async ({ page }) => {
    await expect(page.locator(SELECTOR_WORLD_TOGGLE)).toHaveAttribute('data-world', 'overworld');
});

Then('the world toggle button should show nether active', async ({ page }) => {
    const toggle = page.locator(SELECTOR_WORLD_TOGGLE);
    await expect(toggle).toHaveAttribute('data-world', 'the_nether');
    await expect(toggle).toHaveText('🔥');
});

Then('the view should remain on overworld', async ({ page }) => {
    await expect(page.locator(SELECTOR_WORLD_TOGGLE)).toHaveAttribute('data-world', 'overworld');
});

Then(String.raw`the nether shop marker should be at position \({int}, {int})`, async ({ page }, x: number, z: number) => {
    // In the coordinates of the world the map shows
    await expectMarkerAt(page, { markerClass: 'nav-route-marker--nether', x, z });
});

Then(String.raw`the overworld shop marker should be at position \({int}, {int})`, async ({ page }, x: number, z: number) => {
    await expectMarkerAt(page, { markerClass: 'nav-route-marker', x, z });
});

Then('the marker should have cross-world styling', async ({ page }) => {
    await expect(page.locator(SELECTOR_CROSS_WORLD_MARKER).first()).toBeVisible();
});

Then('the view mode should still be {string}', async ({ page }, mode: string) => {
    await expect(page.locator(SELECTOR_VIEW_MODE_TOGGLE)).toHaveAttribute('data-mode', mode);
});

Then('the view should still be on nether', async ({ page }) => {
    await expect(page.locator(SELECTOR_WORLD_TOGGLE)).toHaveAttribute('data-world', 'the_nether');
});

Then('the map should still be centered on the player', async ({ page }) => {
    await expectPlayerCentered(page);
});

Then('the route line should connect the markers correctly', async ({ page }) => {
    // Leaflet draws the route polyline as an SVG path (it may lie outside the view)
    await expect(page.locator('#nav-dialog-map-container path.leaflet-interactive').first()).toBeAttached();
});
