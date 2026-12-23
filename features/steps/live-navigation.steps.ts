/**
 * Live navigation step definitions: starting navigation, follow mode,
 * player tracking and the live distance display.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';
import { addTradeToCart, clearCart, openNavigateTab, startNavigation, waitForPlayerPolls, waitForPlayerPosition } from './helpers/navigation';

const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_FOLLOW_TOGGLE = '#nav-follow-toggle';
const SELECTOR_PLAYER_MARKER = '.nav-player-marker';
const SELECTOR_DISTANCE = '#nav-dialog-distance, #nav-live-distance';
const SELECTOR_NAV_MAP_CONTAINER = '#nav-dialog-map-container';

/**
 * Drag the navigation map, which switches it to manual mode.
 * @param page
 */
async function dragNavMap(page: Page): Promise<void> {
    const box = await page.locator(SELECTOR_NAV_MAP_CONTAINER).boundingBox();
    if (!box) { throw new Error('Could not get map container bounding box'); }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2 + 50);
    await page.mouse.up();
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('I have items from multiple shops in my cart', async ({ page }) => {
    // Overworld shops: rows whose world is not the Nether or the End
    const rows = page.locator(`${SELECTOR_TRADE_ROW}:not([data-world*="nether" i], [data-world*="end" i])`);
    await expect(rows.first()).toBeVisible();
    const count = Math.min(2, await rows.count());
    for (let index = 0; index < count; index++) {
        await rows.nth(index).locator('.add-to-cart-btn').click();
    }
});

Given('I clear the cart and add the far shop first then the near shop', async ({ page }) => {
    await clearCart(page);
    // Far Overworld Shop at (800, 400) first, then the Enchanted Items Shop at (50, 50),
    // which is closer to the player at the origin
    await addTradeToCart(page, 'Iron');
    await addTradeToCart(page, 'Diamond Sword');
});

Given(String.raw`I am navigating as {string} at \({int}, {int})`, async ({ page, playerMock }, playerName: string, x: number, z: number) => {
    playerMock.setPosition(x, z, 'World');
    await startNavigation(page, playerName);
});

Given('I am navigating as {string} with yaw {int}', async ({ page, playerMock }, playerName: string, yaw: number) => {
    playerMock.state.rotation = { yaw, pitch: 0, roll: 0 };
    playerMock.setPosition(0, 0, 'World');
    await startNavigation(page, playerName);
});

Given('I am navigating as {string}', async ({ page }, playerName: string) => {
    if (playerName.toLowerCase().includes('nonexistent')) {
        await page.unroute(PLAYERS_ROUTE_PATTERN);
        await page.route(PLAYERS_ROUTE_PATTERN, route => route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ players: [] })
        }));
    }
    await startNavigation(page, playerName);
});

Given('I am navigating as {string} in the overworld', async ({ page, playerMock }, playerName: string) => {
    playerMock.moveToOverworld(0, 0);
    // Only a nether shop in the cart, so the next stop is in the nether
    await clearCart(page);
    await addTradeToCart(page, 'Netherite');
    await startNavigation(page, playerName);
});

Given('the next shop is in the nether', async () => {
    // Set up by the previous step: the cart only holds the nether shop
});

// eslint-disable-next-line no-empty-pattern
Given(String.raw`the next shop is at \({int}, {int})`, async ({}, _x: number, _z: number) => {
    // Documents the mock data: the Overworld Shop is at (100, 200)
});

// eslint-disable-next-line no-empty-pattern
Given(String.raw`the next shop is at \({int}, {int}, {int})`, async ({}, _x: number, _y: number, _z: number) => {
    // Documents the mock data: the Overworld Shop is at (100, 64, 200)
});

Given('the mode is manual', async ({ page }) => {
    await dragNavMap(page);
    await expect(page.locator(SELECTOR_FOLLOW_TOGGLE)).toHaveAttribute('data-mode', 'manual');
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I start navigation', async ({ page }) => {
    if (await page.locator('#cart-badge').evaluate(element => element.classList.contains('hidden'))) {
        await page.locator(SELECTOR_TRADE_ROW).first().locator('.add-to-cart-btn').click();
    }
    await startNavigation(page);
});

When(String.raw`the player API returns position \({int}, {int})`, async ({ playerMock }, x: number, z: number) => {
    playerMock.setPosition(x, z);
});

When('the player marker renders', async ({ page }) => {
    await expect(page.locator(SELECTOR_PLAYER_MARKER)).toBeVisible();
});

When('the player API is polled', async ({ page }) => {
    await waitForPlayerPolls(page, 1);
});

When(String.raw`the player moves to \({int}, {int})`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.setPosition(x, z);
    await waitForPlayerPosition(page, { x, z });
});

When('I pan the map', async ({ page }) => {
    await dragNavMap(page);
});

When('I click the follow toggle button', async ({ page }) => {
    await page.locator(SELECTOR_FOLLOW_TOGGLE).click();
});

When('I type {string} as the player name in the cart', async ({ page }, name: string) => {
    await openNavigateTab(page);
    await page.locator('#player-name-input').fill(name);
    await page.locator('#close-cart').click();
    await expect(page.locator('#cart-dialog')).toBeHidden();
});

Then('the navigation button says {string}', async ({ page }, label: string) => {
    await expect(page.locator('#start-navigation')).toHaveText(label);
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('the follow toggle button should show follow mode', async ({ page }) => {
    await expect(page.locator(SELECTOR_FOLLOW_TOGGLE)).toHaveAttribute('data-mode', 'follow');
});

Then('the follow toggle button should show manual mode', async ({ page }) => {
    await expect(page.locator(SELECTOR_FOLLOW_TOGGLE)).toHaveAttribute('data-mode', 'manual');
});

Then('the follow toggle button tooltip should say {string}', async ({ page }, expectedTooltip: string) => {
    await expect(page.locator(SELECTOR_FOLLOW_TOGGLE)).toHaveAttribute('title', expectedTooltip);
});

Then(String.raw`a player marker should appear on the map at \({int}, {int})`, async ({ page }, x: number, z: number) => {
    await waitForPlayerPosition(page, { x, z });
    await expect(page.locator(SELECTOR_PLAYER_MARKER)).toBeVisible();
});

Then(String.raw`the player marker should move to \({int}, {int})`, async ({ page }, x: number, z: number) => {
    await waitForPlayerPosition(page, { x, z });
    await expect(page.locator(SELECTOR_PLAYER_MARKER)).toBeVisible();
});

Then('it should show an arrow pointing west', async ({ page }) => {
    // The view beam points up (north) at 0 degrees, turning clockwise: west is 270
    const marker = page.locator(SELECTOR_PLAYER_MARKER);
    await expect(marker).toBeVisible();
    await expect.poll(() => marker.evaluate((element) => {
        const degrees = Number.parseFloat((element as HTMLElement).style.getPropertyValue('--heading'));
        return Math.round(((degrees % 360) + 360) % 360);
    }), { message: 'direction of the view beam' }).toBe(270);
});

Then('I should see {string} in the distance display', async ({ page }, text: string) => {
    await expect(page.locator(SELECTOR_DISTANCE).first()).toContainText(text);
});

Then('I should not see {string} in the distance display', async ({ page }, text: string) => {
    await expect(page.locator(SELECTOR_DISTANCE).first()).not.toBeEmpty();
    await expect(page.locator(SELECTOR_DISTANCE).first()).not.toContainText(text);
});

Then('the distance display should show {string}', async ({ page }, text: string) => {
    await expect(page.locator(SELECTOR_DISTANCE).first()).toContainText(text);
});

Then('the distance display should show a fire indicator for nether', async ({ page }) => {
    // In the unified view, nether shops are marked with a fire emoji
    await expect(page.locator(SELECTOR_DISTANCE).first()).toContainText('🔥');
});

Then(String.raw`the first stop on the nav map should be the {word} shop at \({int}, {int})`, async ({ page }, _which: string, expectedX: number, expectedZ: number) => {
    // The nav map draws its stops in the optimised route order, not cart insertion order
    await expect.poll(() => page.evaluate(() => {
        const stop = globalThis.__navCurrentWorldRoute?.[0];
        return stop ? { x: stop.x, z: stop.z } : undefined;
    }), { message: 'first stop of the nav map route' }).toEqual({ x: expectedX, z: expectedZ });
});

Then('the cart\'s Route tab, opened while navigating, lists {string} first', async ({ page }, item: string) => {
    await openNavigateTab(page);
    await expect(page.locator('#nav-timeline .timeline-stop .stop-text').first()).toContainText(item);
});
