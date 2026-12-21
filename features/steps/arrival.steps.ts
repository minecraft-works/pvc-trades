/**
 * Arrival step definitions: a stop is reached once the player has stood
 * within 4 blocks of it (across and up or down, in its world) for 5 seconds
 * (ADR-050, routing/navigation-helpers.ts), and is then bought: it leaves the
 * cart. The page's clock is paused, so the scenarios step it to the
 * millisecond instead of waiting.
 */
import { expect } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';
import { expectBoughtAt, linesAt, undoBought } from './helpers/bought';
import { addTradeToCart, clearCart, stepClockUntilPosition } from './helpers/navigation';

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

When('I put that shop back with Undo', async ({ page }) => {
    await undoBought(page);
});

When('the map server stops sending positions', async ({ page }) => {
    // Registered last, so it wins over the player mock
    await page.route(PLAYERS_ROUTE_PATTERN, route => route.abort());
});

Then(String.raw`the shop at \({int}, {int}) is still in my cart`, async ({ page }, x: number, z: number) => {
    await expect(page.locator('.nav-route-marker').first()).toBeAttached();
    expect(await linesAt(page, x, z)).toBeGreaterThan(0);
});

Then(String.raw`the shop at \({int}, {int}) is bought: off my cart`, async ({ page }, x: number, z: number) => {
    await expectBoughtAt(page, x, z);
});
