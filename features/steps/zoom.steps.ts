/**
 * Zoom behavior step definitions
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { waitForPlayerPosition, zoomNavMapTo } from './helpers/navigation';
import { waitForAnimationFrames } from './helpers/page';

const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_ADD_TO_CART = '.add-to-cart-btn';
const SELECTOR_MAP_CONTAINER = '#nav-dialog-map-container';

/** Map centre recorded before the player moved, to check the map stays put */
const centersBeforeUpdate = new WeakMap<Page, { lat: number; lng: number }>();

/**
 * Current zoom of the navigation map.
 * @param page
 */
async function navMapZoom(page: Page): Promise<number | undefined> {
    return page.evaluate(() => globalThis.__navMap?.getZoom());
}

/**
 * Current centre of the navigation map.
 * @param page
 */
async function navMapCenter(page: Page): Promise<{ lat: number; lng: number } | undefined> {
    return page.evaluate(() => {
        const center = globalThis.__navMap?.getCenter();
        return center ? { lat: center.lat, lng: center.lng } : undefined;
    });
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the app is loaded with shops in the overworld', async ({ page, playerMock }) => {
    // Start from an empty cart and no navigation progress
    await page.addInitScript(() => {
        localStorage.removeItem('shop-trades-cart');
        localStorage.removeItem('shop-trades-nav-progress');
    });
    await setupPlayerApiMock(page, playerMock);
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);

    await page.goto('/');
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
});

Given('I have items in my cart', async ({ page }) => {
    // Two shops, so the route still has a stop after arriving at one
    // Overworld Shop at (100, 200) - sells Emeralds
    await page.locator(SELECTOR_TRADE_ROW).filter({ hasText: 'Emerald' }).filter({ hasText: 'Diamond' }).first()
        .locator(SELECTOR_ADD_TO_CART).click();
    // Far Overworld Shop at (800, 400) - sells Iron Ingots
    await page.locator(SELECTOR_TRADE_ROW).filter({ hasText: 'Iron Ingot' }).first().locator(SELECTOR_ADD_TO_CART).click();
});

Given('I am in manual mode', async ({ page }) => {
    const mapContainer = page.locator(SELECTOR_MAP_CONTAINER);
    await mapContainer.dragTo(mapContainer, {
        sourcePosition: { x: 100, y: 100 },
        targetPosition: { x: 150, y: 150 }
    });
    await expect(page.locator('#nav-follow-toggle')).toHaveAttribute('data-mode', 'manual');
});

Given('I manually zoom to level {int}', async ({ page }, zoomLevel: number) => {
    await zoomNavMapTo(page, zoomLevel);
});

// ============================================================================
// WHEN Steps
// ============================================================================

When(String.raw`player is at position \({int}, {int}, {int})`, async ({ page, playerMock }, x: number, y: number, z: number) => {
    playerMock.setPosition(x, z, undefined, y);
    await waitForPlayerPosition(page, { x, z, y });
});

When('player position updates', async ({ page, playerMock }) => {
    const center = await navMapCenter(page);
    if (!center) { throw new Error('The navigation map is not open'); }
    centersBeforeUpdate.set(page, center);
    playerMock.setPosition(50, 50);
    await waitForPlayerPosition(page, { x: 50, z: 50 });
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('the map should be at zoom level {int}', async ({ page }, zoomLevel: number) => {
    // Follow mode eases the zoom towards the altitude's zoom level
    await expect.poll(async () => Math.abs((await navMapZoom(page) ?? Number.NaN) - zoomLevel), {
        message: `distance of the map zoom from ${zoomLevel}`,
    }).toBeLessThan(0.25);
});

Then('the map should stay at zoom {int}', async ({ page }, zoomLevel: number) => {
    expect(await navMapZoom(page)).toBeCloseTo(zoomLevel, 1);
});

Then('the map should not re-center', async ({ page }) => {
    // Follow mode would move the map on the next animation frames
    await waitForAnimationFrames(page);
    const before = centersBeforeUpdate.get(page);
    const after = await navMapCenter(page);
    expect(after?.lat).toBeCloseTo(before?.lat ?? Number.NaN, 0);
    expect(after?.lng).toBeCloseTo(before?.lng ?? Number.NaN, 0);
});
