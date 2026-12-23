/**
 * Shop tooltip step definitions: the shopping list shown when the player
 * enters the area around a shop in the route.
 */
import { expect } from '@playwright/test';

import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { setupColoredTileMocks, setupMultiWorldDataMock } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { openNavigateTab, startNavigation, stepClockUntilPosition, waitForPlayerPosition } from './helpers/navigation';

const SELECTOR_SHOP_TOOLTIP = '#nav-shop-tooltip';

/** Far outside every shop area of the mock data */
const FAR_AWAY = { x: 1000, z: 1000 };

/** Inside the 100-block shop area, but outside the 8-block auto-complete radius */
const AREA_OFFSET = 10;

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

Given('{int} trade of the shop is bought', async ({ page }, count: number) => {
    await openNavigateTab(page);
    const stops = page.locator('.timeline-stop');
    // The timeline is drawn by the navigation's code, which loads on demand
    await expect(stops.first()).toBeVisible();
    const before = await stops.count();
    for (let index = 0; index < count; index++) {
        await page.locator('.timeline-dot').first().click();
    }
    await expect(stops).toHaveCount(before - count);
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
    await stepClockUntilPosition(page, { x: x + AREA_OFFSET, z });
});

When(String.raw`the player enters the area of the shop at \({int}, {int}) on the next poll`, async ({ page, playerMock }, x: number, z: number) => {
    // The tooltip then opened at most one clock slice before the clock stopped
    const target = { x: x + AREA_OFFSET, z };
    playerMock.setPosition(target.x, target.z, 'World', 64);
    await stepClockUntilPosition(page, target);
});

When(String.raw`the player moves within the area of the shop at \({int}, {int})`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.setPosition(x + 2 * AREA_OFFSET, z, 'World', 64);
    await stepClockUntilPosition(page, { x: x + 2 * AREA_OFFSET, z });
});

When('the player leaves the shop area', async ({ page, playerMock }) => {
    playerMock.setPosition(FAR_AWAY.x, FAR_AWAY.z, 'World', 64);
    await stepClockUntilPosition(page, FAR_AWAY);
});

Given('the shop tooltip is visible', async ({ page }) => {
    await expect(page.locator(SELECTOR_SHOP_TOOLTIP)).toBeVisible();
});

When('I end the route and navigate again as {string} where I stand', async ({ page }, playerName: string) => {
    await page.locator('#stop-nav').click();
    // End route opens the cart on its Route tab, where navigation starts again
    await expect(page.locator('#cart-dialog')).toBeVisible();
    await page.locator('#player-name-input').fill(playerName);
    await page.locator('#start-navigation').click();
    await expect.poll(() => page.evaluate(() => globalThis.__navMap !== undefined)).toBe(true);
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
    await expect(page.locator(SELECTOR_SHOP_TOOLTIP).locator('.trade-get', { hasText: itemName })).toBeVisible();
});
