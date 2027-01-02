/**
 * Route progress step definitions: a stop reached on arrival or ticked off by
 * hand is bought, so it leaves the cart (with an Undo); route recalculation;
 * and what was bought stays off the cart after a reload.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { ARRIVAL_DWELL_MS } from '../../src/contracts/route';
import { Given, Then, When } from './fixtures';
import { cartLineCount, undoBought } from './helpers/bought';
import { openNavigateTab, playerMarkerAndLine, startNavigation, stepClockUntilPosition } from './helpers/navigation';

const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_TIMELINE_STOP = '.timeline-stop';
const SELECTOR_TIMELINE_DOT = '.timeline-dot';
const SELECTOR_NAV_DIALOG_OPEN = '#nav-dialog[open]';
const SELECTOR_BOUGHT_TOAST = '.toast';
const SELECTOR_PLAYER_LINE = 'path.leaflet-interactive[stroke="#22c55e"]';

/** Within the 4-block arrival radius of the Overworld Shop at (100, 200) */
const ARRIVAL_POSITION = { x: 100, z: 197 };

/**
 * Stand at a shop until it is reached, and so bought: the page's clock
 * (installed by the feature's Background) runs the 5 seconds at once;
 * navigation must stay open
 * @param page
 * @param seconds - How long to stand there
 * @param count - Cart lines bought by then
 */
async function standUntilStopsReached(page: Page, seconds: number, count: number): Promise<void> {
    const before = await cartLineCount(page);
    await page.clock.runFor(seconds * 1000);
    await expect.poll(() => cartLineCount(page), { message: 'the cart\'s lines left after buying' }).toBe(before - count);
}

/**
 * Add the first trade rows to the cart.
 * @param page
 * @param count
 */
async function addFirstTrades(page: Page, count: number): Promise<void> {
    const rows = page.locator(SELECTOR_TRADE_ROW);
    await expect(rows.first()).toBeVisible();
    for (let index = 0; index < count; index++) {
        await rows.nth(index).locator('.add-to-cart-btn').click();
    }
}

/**
 * Add trades to the cart and show the route on the cart's Navigate tab.
 * @param page
 * @param count
 */
async function showRouteWith(page: Page, count: number): Promise<void> {
    await addFirstTrades(page, count);
    await openNavigateTab(page);
    await expect(page.locator(SELECTOR_TIMELINE_DOT).first()).toBeVisible();
}

/**
 * Start over with an empty cart and no navigation progress.
 * @param page
 */
async function resetCartAndProgress(page: Page): Promise<void> {
    await page.evaluate(() => {
        localStorage.removeItem('shop-trades-cart');
        localStorage.removeItem('shop-trades-nav-progress');
    });
    await page.reload();
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
}

/**
 * Show the route timeline on the cart's Navigate tab, stopping navigation first if needed.
 * @param page
 */
async function showRouteTimeline(page: Page): Promise<void> {
    if (await page.locator(SELECTOR_NAV_DIALOG_OPEN).isVisible()) {
        // Stopping navigation reopens the cart dialog
        await page.locator('#stop-nav').click();
        await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeHidden();
    }
    if (!await page.locator('#cart-dialog[open]').isVisible()) {
        await page.locator('#open-cart').click();
    }
    await page.locator('#tab-navigate').click();
}

/**
 * Move the player into the arrival radius of the Overworld Shop.
 * @param page
 * @param playerMock
 * @param playerMock.setPosition
 */
async function arriveAtOverworldShop(page: Page, playerMock: { setPosition: (x: number, z: number) => void }): Promise<void> {
    playerMock.setPosition(ARRIVAL_POSITION.x, ARRIVAL_POSITION.z);
    await stepClockUntilPosition(page, ARRIVAL_POSITION);
    await standUntilStopsReached(page, ARRIVAL_DWELL_MS / 1000, 1);
}

// ============================================================================
// Auto-advance
// ============================================================================

Given('I am navigating with {int} shops in my route', async ({ page }, shopCount: number) => {
    await resetCartAndProgress(page);
    await addFirstTrades(page, shopCount);
    await startNavigation(page);
});

Given('I am navigating with {int} shop remaining', async ({ page }, count: number) => {
    await resetCartAndProgress(page);
    // The Overworld Shop at (100, 200): gives Emerald for Diamond
    await page.locator('.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]').click();
    await startNavigation(page);
    await expect.poll(() => page.evaluate(() => globalThis.__navCurrentRoute?.length ?? 0), { message: 'open stops' }).toBe(count);
});

When('I auto-complete the first shop', async ({ page, playerMock }) => {
    await arriveAtOverworldShop(page, playerMock);
});

When('I auto-complete the last shop', async ({ page, playerMock }) => {
    await arriveAtOverworldShop(page, playerMock);
});

When('I stay at the shop for {int} seconds', async ({ page }, seconds: number) => {
    await standUntilStopsReached(page, seconds, 1);
});

When(String.raw`player moves to \({int}, {int})`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.setPosition(x, z);
    await stepClockUntilPosition(page, { x, z });
});

Then('the next shop should become the current target', async ({ page }) => {
    // The bought stop left the route: the next one is its first
    await expect(page.locator(SELECTOR_TIMELINE_STOP).first()).toHaveClass(/current/);
});

Then('the route should have {int} remaining shops', async ({ page }, count: number) => {
    await showRouteTimeline(page);
    await expect(page.locator(SELECTOR_TIMELINE_STOP)).toHaveCount(count);
});

Then('the route polyline should update', async ({ page }) => {
    // Back on the navigation map, the remaining stops are joined by a visible route line
    await page.locator('#start-navigation').click();
    await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeVisible();
    await expect(page.locator('path.leaflet-interactive:not([d="M0 0"])').first()).toBeVisible();
});

Then('I should see {string}', async ({ page }, text: string) => {
    // The completion message appears in the distance display
    await expect(page.locator('#nav-dialog-distance, #nav-live-distance').first()).toContainText(text);
});

// ============================================================================
// Manual completion
// ============================================================================

Given('I am navigating with shops in my route', async ({ page }) => {
    await showRouteWith(page, 2);
});

Given('I am navigating and have the cart dialog visible', async ({ page }) => {
    await showRouteWith(page, 1);
});

When('I click the dot for the first shop', async ({ page }) => {
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
});

When('I mark a shop as complete in the navigation dialog', async ({ page }) => {
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
});

When('I undo buying it', async ({ page }) => {
    await undoBought(page);
});

Then('the stop leaves the route, and a toast says it was bought', async ({ page }) => {
    await expect(page.locator(SELECTOR_TIMELINE_STOP)).toHaveCount(1);
    await expect(page.locator(SELECTOR_BOUGHT_TOAST, { hasText: /Bought \d/ }).getByRole('button', { name: 'Undo' })).toBeVisible();
});

Then('the route has {int} stops again', async ({ page }, count: number) => {
    await expect(page.locator(SELECTOR_TIMELINE_STOP)).toHaveCount(count);
});

Then('the Cart tab no longer lists it', async ({ page }) => {
    await page.locator('#tab-cart').click();
    // The cart had a line from each of two shops
    await expect(page.locator('.cart-item')).toHaveCount(1);
});
// ============================================================================
// Route recalculation
// ============================================================================

Given(String.raw`the route is optimized from \({int}, {int})`, async ({ page }, x: number, z: number) => {
    await expect.poll(() => routeStartsNearest(page, x, z), { message: `route starts at the stop nearest to (${x}, ${z})` }).toBe(true);
});

When(String.raw`player moves more than {int} blocks to \({int}, {int})`, async ({ page, playerMock }, distance: number, x: number, z: number) => {
    const from = playerMock.state.position;
    expect(Math.hypot(x - from.x, z - from.z), 'the move is long enough').toBeGreaterThan(distance);
    playerMock.setPosition(x, z);
    await stepClockUntilPosition(page, { x, z });
});

/**
 * Whether the current navigation route starts at the stop nearest to a position.
 * @param page
 * @param x
 * @param z
 */
async function routeStartsNearest(page: Page, x: number, z: number): Promise<boolean> {
    return page.evaluate(({ playerX, playerZ }) => {
        const route = globalThis.__navCurrentWorldRoute ?? [];
        const distances = route.map(stop => Math.hypot(stop.displayX - playerX, stop.displayZ - playerZ));
        const first = distances[0];
        return first !== undefined && first <= Math.min(...distances);
    }, { playerX: x, playerZ: z });
}

Then(String.raw`the route should be recalculated from \({int}, {int})`, async ({ page }, x: number, z: number) => {
    // The recalculated route starts at the stop nearest to the player's new position
    await expect.poll(() => routeStartsNearest(page, x, z), { message: `route starts at the stop nearest to (${x}, ${z})` })
        .toBe(true);
});

Then('a dotted green line should connect player to shop', async ({ page }) => {
    await expect(page.locator(SELECTOR_PLAYER_LINE).first()).toBeVisible();
});

Then('the dotted line should update to new positions', async ({ page }) => {
    await expect(page.locator(SELECTOR_PLAYER_LINE).first()).toBeVisible();
});

/** One animation frame of page time */
const FRAME_MS = 16;

/** Frames to watch the marker glide for: about half of its glide to a new position (ADR-011) */
const GLIDE_FRAMES = 30;

/** The dotted line noted, per page */
const notedLine = new WeakMap<Page, number>();

When('I note the dotted line', async ({ page }) => {
    await expect.poll(async () => {
        const { lineId } = await playerMarkerAndLine(page);
        return lineId;
    }, { message: 'the dotted line' }).toBeDefined();
    const { lineId } = await playerMarkerAndLine(page);
    if (lineId !== undefined) { notedLine.set(page, lineId); }
});

Then('the dotted line should start at the player\'s marker in every frame while the marker glides', async ({ page }) => {
    const drawnAt = new Set<string>();
    for (let frame = 0; frame < GLIDE_FRAMES; frame++) {
        const { marker, lineStart } = await playerMarkerAndLine(page);
        expect(marker, `the player's marker, frame ${String(frame)}`).toBeDefined();
        expect(lineStart, `the start of the dotted line, frame ${String(frame)}`).toEqual(marker);
        drawnAt.add(JSON.stringify(marker));
        await page.clock.runFor(FRAME_MS);
    }
    // The marker did glide, not jump: it was drawn at many places on its way
    expect(drawnAt.size, 'places the marker was drawn at').toBeGreaterThan(GLIDE_FRAMES / 2);
});

Then('the dotted line should be the one I noted', async ({ page }) => {
    const noted = notedLine.get(page);
    if (noted === undefined) { throw new Error('No dotted line was noted'); }
    const { lineId } = await playerMarkerAndLine(page);
    expect(lineId).toBe(noted);
});

// ============================================================================
// Persistence
// ============================================================================

Given('I buy the stop on the route by its dot', async ({ page }) => {
    await resetCartAndProgress(page);
    await showRouteWith(page, 1);
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
    await expect.poll(() => cartLineCount(page)).toBe(0);
});

When('I reload the page', async ({ page }) => {
    await page.reload();
});

When('I start navigation again', async ({ page }) => {
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
    await startNavigation(page);
});

Then('my cart is still empty', async ({ page }) => {
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
    await page.locator('#open-cart').click();
    await expect(page.locator('.cart-item')).toHaveCount(0);
});

Given('a stop of my cart was ticked off before this page opened', async ({ page }) => {
    await openNavigateTab(page);
    await expect.poll(() => page.locator(SELECTOR_TIMELINE_DOT).count()).toBeGreaterThan(1);
    // As this device kept it before stops were bought on being ticked off
    const key = await page.locator('.add-to-cart-btn.in-cart').first().getAttribute('data-trade-key');
    await page.evaluate((tick) => { localStorage.setItem('shop-trades-nav-progress', JSON.stringify({ completedKeys: [tick], currentIndex: 0 })); }, key);
    await page.reload();
});

Then('that stop is bought: off my cart, with an Undo', async ({ page }) => {
    await expect(page.locator(SELECTOR_BOUGHT_TOAST, { hasText: /Bought \d/ }).getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('shop-trades-nav-progress') ?? '{}') as { completedKeys?: unknown[] }).completedKeys?.length ?? 0)).toBe(0);
});