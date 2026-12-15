/**
 * Arrival step definitions: a stop is reached once the player has stood
 * within 4 blocks of it (across and up or down, in its world) for 5 seconds
 * (ADR-050, routing/navigation-helpers.ts). The page's clock is paused, so
 * the scenarios step it to the millisecond instead of waiting.
 */
import { expect } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';
import { addTradeToCart, clearCart, stepClockUntilPosition } from './helpers/navigation';

const SELECTOR_COMPLETED_MARKER = '.nav-route-marker--completed';

Given('time runs on a controllable clock', async ({ page }) => {
    // Before the app loads: its timers (polls, the arrival check) then run on Playwright's clock
    await page.clock.install();
});

Given(String.raw`only the Blaze rod trade of the nether shop at \(100, 50) is in my cart`, async ({ page }) => {
    await clearCart(page);
    await addTradeToCart(page, 'Blaze');
});

When(String.raw`player moves to \({int}, {int}) on the next poll`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.setPosition(x, z, 'World', 64);
    await stepClockUntilPosition(page, { x, z });
});

When(String.raw`player moves to the overworld at \({int}, {int}) on the next poll`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.moveToOverworld(x, z, 64);
    await stepClockUntilPosition(page, { x, z });
});

When(String.raw`player goes through a portal to the nether at \({int}, {int}) on the next poll`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.moveToNether(x, z, 64);
    // That poll redraws the map for the new world and starts the arrival there
    await stepClockUntilPosition(page, { x, z });
});

When('I untick that shop on the navigation map', async ({ page }) => {
    await page.locator(SELECTOR_COMPLETED_MARKER).click();
    await expect(page.locator(SELECTOR_COMPLETED_MARKER)).toHaveCount(0);
});

When('the map server stops sending positions', async ({ page }) => {
    // Registered last, so it wins over the player mock
    await page.route(PLAYERS_ROUTE_PATTERN, route => route.abort());
});

Then('the next shop should not be ticked off yet', async ({ page }) => {
    await expect(page.locator('.nav-route-marker').first()).toBeAttached();
    await expect(page.locator(SELECTOR_COMPLETED_MARKER)).toHaveCount(0);
});

Then('the next shop should be ticked off', async ({ page }) => {
    await expect(page.locator(SELECTOR_COMPLETED_MARKER)).toHaveCount(1);
});
