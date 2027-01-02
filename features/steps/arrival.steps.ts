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
import { addTradeToCart, appliedPlayerPosition, clearCart, expectMarkerAt, stepClockUntilPosition } from './helpers/navigation';
import { failUntilBack } from './helpers/outage';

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

/**
 * A request the map server leaves unanswered: the page's own time-out ends it
 * @returns A promise that never settles
 */
const unanswered = (): Promise<void> => new Promise<void>(() => undefined);

When('the map server stops sending positions', async ({ page }) => {
    // Silence, as the stream is while nobody moves: no poll is answered, each ends at its time-out
    await failUntilBack(page, PLAYERS_ROUTE_PATTERN, unanswered);
});

When('the map server can\'t be reached', async ({ page }) => {
    // Every poll fails at once: the feed then has no players, as when the player is offline
    await failUntilBack(page, PLAYERS_ROUTE_PATTERN, route => route.abort('internetdisconnected'));
});

Then(String.raw`the shop at \({int}, {int}) is still in my cart`, async ({ page }, x: number, z: number) => {
    await expect(page.locator('.nav-route-marker').first()).toBeAttached();
    expect(await linesAt(page, x, z)).toBeGreaterThan(0);
});

Then(String.raw`the shop at \({int}, {int}) is bought: off my cart`, async ({ page }, x: number, z: number) => {
    await expectBoughtAt(page, x, z);
});

Then(String.raw`the player marker stays at \({int}, {int})`, async ({ page }, x: number, z: number) => {
    // The last position the navigation had: no newer one came
    expect(await appliedPlayerPosition(page)).toMatchObject({ x, z });
    await expectMarkerAt(page, { markerClass: 'nav-player-marker', x, z });
});
