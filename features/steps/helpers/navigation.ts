/**
 * Shared helpers for navigation scenarios: starting navigation, waiting for
 * player polls and checking where the player sits on the navigation map.
 *
 * Every wait here ends on a condition the app makes observable, never on a
 * fixed delay, so the steps are as fast as the app and fail with a reason.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN } from '../../../tests/helpers/endpoints';
import { isTileRequestUrl, tileWorldLabel } from '../../../tests/helpers/tile-url';

/** Player name the mocks answer for */
export const TEST_PLAYER = 'TestPlayer';

const SELECTOR_CART_DIALOG = '#cart-dialog';
const SELECTOR_NAV_DIALOG_OPEN = '#nav-dialog[open]';
const SELECTOR_NAV_MAP_CONTAINER = '#nav-dialog-map-container';
const SELECTOR_PLAYER_MARKER = '.nav-player-marker';

/** Player position the app exposes after applying a poll */
export interface AppliedPlayerPosition {
    x: number;
    y: number;
    z: number;
    world: string;
}

/**
 * Open the cart dialog on its Navigate tab.
 * @param page
 */
export async function openNavigateTab(page: Page): Promise<void> {
    await page.locator('#open-cart').click();
    await expect(page.locator(SELECTOR_CART_DIALOG)).toBeVisible();
    await page.locator('#tab-navigate').click();
}

/**
 * Start navigation from the cart's Navigate tab and wait for the navigation dialog.
 * @param page
 * @param playerName
 */
export async function startNavigation(page: Page, playerName = TEST_PLAYER): Promise<void> {
    await openNavigateTab(page);
    await page.locator('#player-name-input').fill(playerName);
    await page.locator('#start-navigation').click();
    await expect(page.locator(SELECTOR_NAV_DIALOG_OPEN)).toBeVisible();
}

/**
 * Add the first trade row matching a text to the cart.
 * @param page
 * @param text
 */
export async function addTradeToCart(page: Page, text: string): Promise<void> {
    await page.locator('.trade-row').filter({ hasText: text }).first().locator('.add-to-cart-btn').click();
}

/**
 * The player position the app last applied, if any.
 * @param page
 */
export async function appliedPlayerPosition(page: Page): Promise<AppliedPlayerPosition | undefined> {
    return page.evaluate(() =>
        (globalThis as unknown as { __currentPlayerPosition?: AppliedPlayerPosition }).__currentPlayerPosition);
}

/**
 * Wait until the app has applied a player poll, optionally one at a given position.
 *
 * The app sets the position and then updates markers, distance, auto-advance
 * and the shop tooltip in the same task, so once the position shows up all of
 * that has happened too.
 * @param page
 * @param expected - Position (and optionally altitude) the poll must report
 * @param expected.x
 * @param expected.z
 * @param expected.y
 */
export async function waitForPlayerPosition(page: Page, expected?: { x: number; z: number; y?: number }): Promise<void> {
    await expect.poll(async () => {
        const position = await appliedPlayerPosition(page);
        if (!position || !expected) { return position !== undefined; }
        return position.x === expected.x && position.z === expected.z && (expected.y === undefined || position.y === expected.y);
    }, { message: `player position ${JSON.stringify(expected ?? 'any')} applied` }).toBe(true);
}

/**
 * Wait until the player endpoint has answered a number of further polls.
 *
 * Used where a scenario asserts that something does NOT happen on a poll:
 * after two more answered polls the app has handled at least one full poll
 * with the current mock state.
 * @param page
 * @param count
 */
export async function waitForPlayerPolls(page: Page, count = 2): Promise<void> {
    for (let index = 0; index < count; index++) {
        await page.waitForResponse(PLAYERS_ROUTE_PATTERN);
    }
}

/**
 * Record the world ('overworld' | 'nether') of every tile the page requests.
 * @param page
 * @param worlds
 */
export function trackTileWorlds(page: Page, worlds: string[]): void {
    page.on('request', request => {
        if (isTileRequestUrl(request.url())) {
            worlds.push(tileWorldLabel(request.url()));
        }
    });
}

/**
 * Distance of the player marker from the map centre, as a fraction of the map size.
 * @param page
 */
async function playerMarkerOffset(page: Page): Promise<{ x: number; y: number } | undefined> {
    return page.evaluate(({ containerSelector, markerSelector }) => {
        const container = document.querySelector(containerSelector)?.getBoundingClientRect();
        const marker = document.querySelector(markerSelector)?.getBoundingClientRect();
        if (!container || !marker || container.width === 0 || marker.width === 0) { return; }
        const markerX = marker.left + marker.width / 2 - container.left;
        const markerY = marker.top + marker.height / 2 - container.top;
        return {
            x: Math.abs(markerX - container.width / 2) / container.width,
            y: Math.abs(markerY - container.height / 2) / container.height,
        };
    }, { containerSelector: SELECTOR_NAV_MAP_CONTAINER, markerSelector: SELECTOR_PLAYER_MARKER });
}

/**
 * Zoom the navigation map to a level with Leaflet's keyboard zoom ('+'/'-').
 * Follow mode sets the zoom from the player's altitude, so use this in manual mode.
 * @param page
 * @param level
 */
export async function zoomNavMapTo(page: Page, level: number): Promise<void> {
    const zoom = async (): Promise<number> => await page.evaluate(() => globalThis.__navMap?.getZoom()) ?? level;
    await page.locator(`${SELECTOR_NAV_MAP_CONTAINER}.leaflet-container`).focus();
    for (let current = await zoom(); Math.round(current) !== level; current = await zoom()) {
        await page.keyboard.press(current > level ? 'Minus' : 'Equal');
        await expect.poll(zoom, { message: 'navigation map zoom' }).not.toBe(current);
    }
}

/**
 * Expect the map to (eventually) keep the player marker in its central half.
 * The follow animation eases the map towards the player, so this polls.
 * @param page
 */
export async function expectPlayerCentered(page: Page): Promise<void> {
    await expect(page.locator(SELECTOR_PLAYER_MARKER)).toBeVisible();
    await expect.poll(async () => {
        const offset = await playerMarkerOffset(page);
        return offset !== undefined && offset.x < 0.25 && offset.y < 0.25;
    }, { message: 'player marker near the map centre' }).toBe(true);
}
