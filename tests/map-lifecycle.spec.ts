/**
 * Lifecycle of the maps: closing the shop map ends its player polling,
 * reopening it does not add pollers, polling pauses while the page is hidden,
 * and a map closed right after a drag stops moving.
 *
 * Time is controlled with Playwright's clock in the polling tests: it is paused
 * before the map opens, and advanced one poll interval at a time, each step
 * waiting for that poll's request to finish before the next.
 */

import type { Page } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from './helpers/endpoints';
import { expect, test } from './helpers/global-setup';
import { setupMockRoutes, showAllTrades, VIEWPORT, waitForAppReady } from './helpers/layout-fixtures';
import { createPlayerMock, setupPlayerApiMock } from './helpers/player-mocks';
import { TEST_APP_CONFIG } from './helpers/test-config';

const REFRESH_MS = TEST_APP_CONFIG.squaremap.playerRefreshMs;
const MAP_DIALOG = '#map-dialog';
/** One animation frame and a bit, for stepping the paused clock */
const FRAME_MS = 20;

/** Requests for player positions so far */
interface RequestCounter {
    count: number;
}

/**
 * Answer player requests with no players, counting them
 * @param page - Playwright page
 * @returns Counter of player requests
 */
async function countPlayerRequests(page: Page): Promise<RequestCounter> {
    const counter: RequestCounter = { count: 0 };
    await page.route(PLAYERS_ROUTE_PATTERN, async route => {
        counter.count++;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ players: [] }) });
    });
    return counter;
}

/**
 * Let the page handle the tasks already queued (a finished response, its JSON):
 * a message channel round trip is a real task, unaffected by the paused clock
 * @param page - Playwright page
 */
async function settle(page: Page): Promise<void> {
    await page.evaluate(() => new Promise<void>(resolve => {
        const channel = new MessageChannel();
        channel.port1.addEventListener('message', () => { resolve(); });
        channel.port1.start();
        channel.port2.postMessage(undefined);
    }));
}

/**
 * Run `action` and wait until the player request it causes has finished
 * @param page - Playwright page
 * @param action - Starts the poll
 */
async function untilPollFinished(page: Page, action: () => Promise<void>): Promise<void> {
    // Not the stream: it is answered 404, and the map polls instead
    const finished = page.waitForEvent('requestfinished', request => PLAYERS_ROUTE_PATTERN.test(request.url()));
    await action();
    await finished;
    await settle(page);
}

/**
 * Open the shop map from the first trade; the clock is paused, so it is
 * stepped until the map (created in an animation frame) exists
 * @param page - Playwright page
 */
async function openShopMap(page: Page): Promise<void> {
    await page.locator('#view-tab-map:enabled').click();
    await expect(page.locator(MAP_DIALOG)).toBeVisible();
    await expect.poll(async () => {
        await page.clock.runFor(FRAME_MS);
        return page.evaluate(() => Boolean((globalThis as { __leafletMap?: unknown }).__leafletMap));
    }).toBe(true);
}

/**
 * Leave the Map view by switching back to the Trades tab
 * @param page - Playwright page
 */
async function closeShopMap(page: Page): Promise<void> {
    await page.locator('#view-tab-trades').click();
    await expect(page.locator(MAP_DIALOG)).toBeHidden();
}

/**
 * Advance the clock one poll interval at a time; each step must make exactly one request
 * @param page - Playwright page
 * @param counter - Player request counter
 * @param intervals - Number of intervals
 */
async function expectOnePollPerInterval(page: Page, counter: RequestCounter, intervals: number): Promise<void> {
    const start = counter.count;
    for (let step = 1; step <= intervals; step++) {
        await untilPollFinished(page, () => page.clock.runFor(REFRESH_MS));
        expect(counter.count).toBe(start + step);
    }
}

/**
 * Pretend the page was hidden or shown again
 * @param page - Playwright page
 * @param state - Visibility to report
 */
async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
    await page.evaluate((visibility) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
        document.dispatchEvent(new Event('visibilitychange'));
    }, state);
}

/**
 * Start navigating to the first trade and wait for the navigation map
 * @param page - Playwright page
 */
async function openNavigationMap(page: Page): Promise<void> {
    await page.locator('.add-to-cart-btn').first().click();
    await page.locator('#open-cart').click();
    await page.locator('#tab-navigate').click();
    await page.locator('#player-name-input').fill('TestPlayer');
    await page.locator('#start-navigation').click();
    await expect(page.locator('.nav-player-marker')).toBeVisible();
}

test.describe('Shop map lifecycle', () => {
    test.beforeEach(async ({ page }) => {
        await page.clock.install();
        await setupMockRoutes(page);
        await page.setViewportSize(VIEWPORT);
        await page.goto('./');
        await waitForAppReady(page);
        await showAllTrades(page);
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
    });

    test('reopening the map keeps one player poll per interval, and closing it stops polling', async ({ page }) => {
        const counter = await countPlayerRequests(page);
        for (let opening = 0; opening < 3; opening++) {
            await untilPollFinished(page, () => openShopMap(page));
            await closeShopMap(page);
        }
        await untilPollFinished(page, () => openShopMap(page));

        await expectOnePollPerInterval(page, counter, 4);

        await closeShopMap(page);
        const afterClose = counter.count;
        await page.clock.runFor(REFRESH_MS * 4);
        await settle(page);
        expect(counter.count).toBe(afterClose);
        // The map is removed with the dialog, so maps can't pile up either
        expect(await page.evaluate(() => (globalThis as { __leafletMap?: unknown }).__leafletMap)).toBeUndefined();
    });

    test('player polling pauses while the page is hidden and polls at once when shown', async ({ page }) => {
        const counter = await countPlayerRequests(page);
        await untilPollFinished(page, () => openShopMap(page));
        await expectOnePollPerInterval(page, counter, 1);

        await setVisibility(page, 'hidden');
        const whileHidden = counter.count;
        await page.clock.runFor(REFRESH_MS * 4);
        await settle(page);
        expect(counter.count).toBe(whileHidden);

        await untilPollFinished(page, () => setVisibility(page, 'visible'));
        expect(counter.count).toBe(whileHidden + 1);
        await expectOnePollPerInterval(page, counter, 2);
    });
});

test.describe('Closing a map right after a drag', () => {
    const maps = [
        { name: 'shop map', container: '#map-container', open: (page: Page) => page.locator('.trade-row').first().locator('.distance').click() },
        { name: 'navigation map', container: '#nav-dialog-map-container', open: openNavigationMap },
    ];

    for (const map of maps) {
        test(`the ${map.name} stops panning when closed during its drag inertia`, async ({ page }) => {
            await setupMockRoutes(page);
            await setupPlayerApiMock(page, createPlayerMock());
            await page.setViewportSize(VIEWPORT);
            await page.goto('./');
            await waitForAppReady(page);
            await showAllTrades(page);
            const errors: string[] = [];
            page.on('pageerror', error => { errors.push(error.message); });
            await map.open(page);
            await expect(page.locator(`${map.container}.leaflet-container`)).toBeVisible();

            // A quick drag: Leaflet keeps the map moving a little (inertia), starting next frame
            const box = await page.locator(map.container).boundingBox();
            if (!box) { throw new Error('map has no box'); }
            await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2, { steps: 5 });
            await page.mouse.up();
            await page.keyboard.press('Escape');
            await page.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => { requestAnimationFrame(resolve); }); }));

            expect(errors).toEqual([]);
        });
    }
});