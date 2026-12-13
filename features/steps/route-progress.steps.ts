/**
 * Route progress step definitions: completing stops automatically on arrival
 * or by hand, route recalculation, and progress that survives reloads and
 * cart changes.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { Given, Then, When } from './fixtures';
import { openNavigateTab, startNavigation, stepClockUntilPosition } from './helpers/navigation';

const SELECTOR_TRADE_ROW = '.trade-row';
const SELECTOR_TIMELINE_STOP = '.timeline-stop';
const SELECTOR_TIMELINE_DOT = '.timeline-dot';
const SELECTOR_COMPLETED_STOP = '.timeline-stop.timeline-status-completed';
const SELECTOR_NAV_DIALOG_OPEN = '#nav-dialog[open]';
const SELECTOR_PLAYER_LINE = 'path.leaflet-interactive[stroke="#22c55e"]';

/** Within the 4-block arrival radius of the Overworld Shop at (100, 200) */
const ARRIVAL_POSITION = { x: 100, z: 197 };

/** A stop counts as reached after standing at it 5 s (ARRIVAL_DWELL_MS in routing/navigation-helpers.ts) */
const ARRIVAL_DWELL_MS = 5000;

/**
 * Stand at a shop until it is ticked off: the page's clock (installed by the
 * feature's Background) runs the 5 seconds at once; navigation must stay open
 * @param page
 * @param seconds - How long to stand there
 * @param count - Stops ticked off by then
 */
async function standUntilStopsReached(page: Page, seconds: number, count: number): Promise<void> {
    await page.clock.runFor(seconds * 1000);
    await expect.poll(() => page.evaluate(() => {
        const stored = JSON.parse(localStorage.getItem('shop-trades-nav-progress') ?? '{}') as { completedKeys?: unknown[] };
        return stored.completedKeys?.length ?? 0;
    })).toBe(count);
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
        await page.locator('#close-nav').click();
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

Given('I am navigating with {int} shop remaining', async ({ page }, _count: number) => {
    await resetCartAndProgress(page);
    // The Overworld Shop at (100, 200): gives Emerald for Diamond
    await page.locator('.add-to-cart-btn[data-trade-key*="Emerald,Diamond"]').click();
    await startNavigation(page);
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

Then('the first shop should be marked as completed', async ({ page }) => {
    await showRouteTimeline(page);
    await expect(page.locator(SELECTOR_TIMELINE_STOP).first()).toHaveClass(/timeline-status-completed/);
});

Then('the first shop should not be marked as completed', async ({ page }) => {
    await showRouteTimeline(page);
    await expect(page.locator(SELECTOR_TIMELINE_STOP).first()).not.toHaveClass(/timeline-status-completed/);
    await expect(page.locator(SELECTOR_COMPLETED_STOP)).toHaveCount(0);
});

Then('the next shop should become the current target', async ({ page }) => {
    await expect(page.locator(SELECTOR_TIMELINE_STOP).nth(1)).toHaveClass(/current/);
});

Then('the route should have {int} remaining shops', async ({ page }, count: number) => {
    await showRouteTimeline(page);
    await expect(page.locator(`${SELECTOR_TIMELINE_STOP}:not(.timeline-status-completed)`)).toHaveCount(count);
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

Given('a shop is marked as completed', async ({ page }) => {
    await showRouteWith(page, 2);
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
    await expect(page.locator(SELECTOR_COMPLETED_STOP)).toHaveCount(1);
});

When('I click the dot for the first shop', async ({ page }) => {
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
});

When('I click the dot for that shop', async ({ page }) => {
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
});

When('I mark a shop as complete in the navigation dialog', async ({ page }) => {
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
});

Then('the shop should be marked as completed', async ({ page }) => {
    await expect(page.locator(SELECTOR_TIMELINE_STOP).first()).toHaveClass(/timeline-status-completed/);
});

Then('the dot should show a checkmark', async ({ page }) => {
    const dot = page.locator(`${SELECTOR_COMPLETED_STOP} ${SELECTOR_TIMELINE_DOT}`).first();
    await expect(dot).toHaveAttribute('aria-label', 'Mark incomplete');
    await expect(dot.locator('svg')).toBeVisible();
});

Then('the shop should be unmarked', async ({ page }) => {
    await expect(page.locator(SELECTOR_COMPLETED_STOP)).toHaveCount(0);
});

Then('the dot should be empty', async ({ page }) => {
    await expect(page.locator(SELECTOR_TIMELINE_DOT).first()).toHaveText('');
});

Then('the cart dialog should also show it as complete', async ({ page }) => {
    await expect(page.locator(SELECTOR_COMPLETED_STOP).first()).toBeVisible();
});

// ============================================================================
// Route recalculation
// ============================================================================

// eslint-disable-next-line no-empty-pattern
Given(String.raw`the route is optimized from \({int}, {int})`, async ({}, _x: number, _z: number) => {
    // The route is optimised from the player's position when navigation starts
});

When(String.raw`player moves more than {int} blocks to \({int}, {int})`, async ({ page, playerMock }, _distance: number, x: number, z: number) => {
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

// ============================================================================
// Persistence
// ============================================================================

Given('I mark shop {int} as complete', async ({ page }, _shopNumber: number) => {
    await showRouteWith(page, 1);
    await page.locator(SELECTOR_TIMELINE_DOT).first().click();
    await expect(page.locator(SELECTOR_COMPLETED_STOP)).toHaveCount(1);
});

When('I reload the page', async ({ page }) => {
    await page.reload();
});

When('I start navigation again', async ({ page }) => {
    await expect(page.locator(SELECTOR_TRADE_ROW).first()).toBeVisible();
    await startNavigation(page);
});

Then('shop {int} should still be marked as complete', async ({ page }, _shopNumber: number) => {
    // Completed stops drop out of the navigation route, so check the route timeline
    await showRouteTimeline(page);
    await expect(page.locator(SELECTOR_COMPLETED_STOP)).toHaveCount(1);
});

/** Trade key of the item a scenario removed from the cart */
const removedTradeKeys = new WeakMap<Page, string>();

/**
 * Trade keys of the result rows whose add button shows the trade is in the cart.
 * @param page
 */
async function tradeKeysInCart(page: Page): Promise<string[]> {
    return page.locator('.add-to-cart-btn.in-cart').evaluateAll(buttons =>
        buttons.map(button => (button as HTMLElement).dataset['tradeKey'] ?? ''));
}

Given('I have completed some shops', async ({ page }) => {
    await openNavigateTab(page);
    // The route renders once the navigation code has loaded
    await expect.poll(() => page.locator(SELECTOR_TIMELINE_DOT).count()).toBeGreaterThan(1);
    const dots = await page.locator(SELECTOR_TIMELINE_DOT).all();
    expect(dots.length).toBeGreaterThan(1);
    for (const dot of dots) {
        await dot.click();
    }
    await expect(page.locator(SELECTOR_COMPLETED_STOP)).toHaveCount(dots.length);
});

When('I remove a completed item from the cart', async ({ page }) => {
    const keysBefore = await tradeKeysInCart(page);
    await page.locator('#tab-cart').click();
    await page.locator('.cart-item .remove-btn').first().click();
    await expect(page.locator('.add-to-cart-btn.in-cart')).toHaveCount(keysBefore.length - 1);
    const keysAfter = new Set(await tradeKeysInCart(page));
    const removedKey = keysBefore.find(key => !keysAfter.has(key));
    if (removedKey === undefined) { throw new Error('Could not tell which trade was removed'); }
    removedTradeKeys.set(page, removedKey);
});

Then('that completion status should be removed', async ({ page }) => {
    const removedKey = removedTradeKeys.get(page);
    if (removedKey === undefined) { throw new Error('No trade was removed'); }
    const remaining = await page.locator('.add-to-cart-btn.in-cart').count();
    await page.locator('#tab-navigate').click();
    await expect(page.locator(SELECTOR_TIMELINE_STOP)).toHaveCount(remaining);
    await expect(page.locator(SELECTOR_COMPLETED_STOP)).toHaveCount(remaining);
    // The saved progress no longer lists the removed trade
    await expect.poll(() => page.evaluate(() => localStorage.getItem('shop-trades-nav-progress') ?? ''))
        .not.toContain(removedKey);
});
