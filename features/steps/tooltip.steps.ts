/**
 * Shop tooltip step definitions: the shopping list shown when the player
 * enters the area around a shop in the route.
 */
import { expect } from '@playwright/test';

import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { appliedPlayerPosition, openNavigateTab, startNavigation, waitForPlayerPosition } from './helpers/navigation';

const SELECTOR_SHOP_TOOLTIP = '#nav-shop-tooltip';

/** Far outside every shop area of the mock data */
const FAR_AWAY = { x: 1000, z: 1000 };

/** Inside the 100-block shop area, but outside the 8-block auto-complete radius */
const AREA_OFFSET = 10;

/** Page time a paused clock is stepped on by while waiting for a poll */
const CLOCK_SLICE_MS = 50;

/** Longest page time to wait for a player poll (two poll intervals) */
const MAX_POLL_WAIT_MS = 2000;

Given('the app is loaded with shops in the overworld and a controllable clock', async ({ page, playerMock }) => {
    // The tooltip hides itself on a timer, which runs on Playwright's clock
    await page.clock.install();
    await setupPlayerApiMock(page, playerMock);
    await setupColoredTileMocks(page);
    await setupMultiWorldDataMock(page);

    await page.goto('/');
    await expect(page.locator('.trade-row').first()).toBeVisible();
});

Given(String.raw`I have both trades of the shop at \({int}, {int}) in my cart`, async ({ page }, x: number, z: number) => {
    // Trade keys start with the shop location: x,y,z,world,...
    const addButtons = page.locator(`.add-to-cart-btn[data-trade-key^="${x},64,${z},"]`);
    await expect(addButtons).toHaveCount(2);
    for (const button of await addButtons.all()) {
        await button.click();
    }
    await expect(page.locator('#cart-badge')).toHaveText('2');
});

Given('{int} trade of the shop is marked complete', async ({ page }, count: number) => {
    await openNavigateTab(page);
    const dots = page.locator('.timeline-dot');
    for (let index = 0; index < count; index++) {
        await dots.nth(index).click();
    }
    await expect(page.locator('.timeline-stop.timeline-status-completed')).toHaveCount(count);
    await page.locator('#close-cart').click();
    await expect(page.locator('#cart-dialog')).toBeHidden();
});

Given('I am navigating as {string} far from the shop', async ({ page, playerMock }, playerName: string) => {
    playerMock.setPosition(FAR_AWAY.x, FAR_AWAY.z, 'World', 64);
    await startNavigation(page, playerName);
    await waitForPlayerPosition(page, FAR_AWAY);
});

When(String.raw`the player enters the area of the shop at \({int}, {int})`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.setPosition(x + AREA_OFFSET, z, 'World', 64);
    await waitForPlayerPosition(page, { x: x + AREA_OFFSET, z });
});

When(String.raw`the player enters the area of the shop at \({int}, {int}) on the next poll`, async ({ page, playerMock }, x: number, z: number) => {
    // With the clock paused, step it on in small slices until a poll applies the
    // new position: the tooltip then opened at most one slice before the clock stopped
    const target = { x: x + AREA_OFFSET, z };
    playerMock.setPosition(target.x, target.z, 'World', 64);
    for (let elapsed = 0; elapsed < MAX_POLL_WAIT_MS; elapsed += CLOCK_SLICE_MS) {
        await page.clock.runFor(CLOCK_SLICE_MS);
        const position = await appliedPlayerPosition(page);
        if (position?.x === target.x && position.z === target.z) { return; }
    }
    throw new Error(`No player poll applied (${target.x}, ${target.z}) within ${MAX_POLL_WAIT_MS} ms of page time`);
});

When(String.raw`the player moves within the area of the shop at \({int}, {int})`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.setPosition(x + 2 * AREA_OFFSET, z, 'World', 64);
    await waitForPlayerPosition(page, { x: x + 2 * AREA_OFFSET, z });
});

When('the player leaves the shop area', async ({ page, playerMock }) => {
    playerMock.setPosition(FAR_AWAY.x, FAR_AWAY.z, 'World', 64);
    await waitForPlayerPosition(page, FAR_AWAY);
});

Given('the shop tooltip is visible', async ({ page }) => {
    await expect(page.locator(SELECTOR_SHOP_TOOLTIP)).toBeVisible();
});

Then('the shop tooltip should be hidden', async ({ page }) => {
    // The hide timer has fired on the page clock by now; no real time is needed
    await expect(page.locator(SELECTOR_SHOP_TOOLTIP)).toBeHidden({ timeout: 500 });
});

Then(/^the shop tooltip should list (\d+) items?$/, async ({ page }, count: string) => {
    const tooltip = page.locator(SELECTOR_SHOP_TOOLTIP);
    await expect(tooltip).toBeVisible();
    await expect(tooltip.locator('li')).toHaveCount(Number(count));
});

Then('the shop tooltip should list {string}', async ({ page }, itemName: string) => {
    await expect(page.locator(SELECTOR_SHOP_TOOLTIP).locator('.item-name', { hasText: itemName })).toBeVisible();
});
