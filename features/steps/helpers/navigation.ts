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

/** Page time a paused clock is stepped on by while waiting for a poll */
const CLOCK_SLICE_MS = 50;

/** The map server's player list is polled this often (config `squaremap.playerRefreshMs`) */
const PLAYER_POLL_MS = 1000;

/** A poll the map server leaves unanswered ends after this long (`PLAYER_FETCH_TIMEOUT_MS`, src/map/players.ts) */
const PLAYER_FETCH_TIMEOUT_MS = 3000;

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
    // The dialog opens before Leaflet and the maps chunk have loaded: a drag before the map exists does nothing
    await expect.poll(() => page.evaluate(() => globalThis.__navMap !== undefined), 'The navigation map should exist').toBe(true);
}

/**
 * Empty the cart (clearing asks for confirmation, then closes the dialog).
 * @param page
 */
export async function clearCart(page: Page): Promise<void> {
    await page.locator('#open-cart').click();
    await expect(page.locator('#cart-dialog')).toBeVisible();
    const clearButton = page.locator('#clear-cart');
    if (await clearButton.isVisible()) {
        await clearButton.click();
        await clearButton.click();
    } else {
        await page.locator('#close-cart').click();
    }
    await expect(page.locator('#cart-dialog')).toBeHidden();
    await expect(page.locator('#cart-badge')).toHaveClass(/hidden/);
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
 * The player position the app last applied, if any (set by the dev server
 * and `--mode e2e` builds only).
 * @param page
 */
export async function appliedPlayerPosition(page: Page): Promise<AppliedPlayerPosition | undefined> {
    return page.evaluate(() => globalThis.__currentPlayerPosition);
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
 * Like {@link waitForPlayerPolls}, on a page whose time runs on Playwright's
 * clock: the clock is moved on a poll interval at a time, so no real time is spent
 * @param page
 * @param count
 */
export async function runPlayerPolls(page: Page, count = 2): Promise<void> {
    for (let index = 0; index < count; index++) {
        const answered = page.waitForResponse(PLAYERS_ROUTE_PATTERN);
        await page.clock.runFor(PLAYER_POLL_MS);
        await answered;
    }
}

/**
 * On a page whose time runs on Playwright's clock, step it on in small slices
 * until a poll has applied a position, instead of waiting for the next poll
 * in real time. With the clock paused, whatever the position starts (the shop
 * tooltip, the arrival timer) started at most one slice before the clock stopped.
 * A poll still waiting for a map server that did not answer ends at its time-out first
 * @param page
 * @param target
 * @param target.x
 * @param target.z
 */
export async function stepClockUntilPosition(page: Page, target: { x: number; z: number }): Promise<void> {
    const limit = PLAYER_FETCH_TIMEOUT_MS + 2 * PLAYER_POLL_MS;
    for (let elapsed = 0; elapsed < limit; elapsed += CLOCK_SLICE_MS) {
        await page.clock.runFor(CLOCK_SLICE_MS);
        const position = await appliedPlayerPosition(page);
        if (position?.x === target.x && position.z === target.z) { return; }
    }
    throw new Error(`No player poll applied (${target.x}, ${target.z}) within ${limit} ms of page time`);
}

/**
 * Start recording every player position the app applies from now on
 * (see {@link appliedPositionHistory})
 * @param page
 */
export async function recordAppliedPositions(page: Page): Promise<void> {
    await page.evaluate(() => {
        let current = globalThis.__currentPlayerPosition;
        const applied: unknown[] = [];
        Reflect.set(globalThis, '__appliedPlayerPositions', applied);
        Object.defineProperty(globalThis, '__currentPlayerPosition', {
            configurable: true,
            get: () => current,
            set: (position: typeof current) => {
                current = position;
                applied.push(position);
            },
        });
    });
}

/**
 * The player positions the app applied since {@link recordAppliedPositions}, in order
 * @param page
 * @returns Positions (x and z)
 */
export async function appliedPositionHistory(page: Page): Promise<{ x: number; z: number }[]> {
    return page.evaluate(() => {
        const applied: unknown = Reflect.get(globalThis, '__appliedPlayerPositions');
        return (Array.isArray(applied) ? applied as AppliedPlayerPosition[] : []).map(({ x, z }) => ({ x, z }));
    });
}

/**
 * Where the dotted line from the player to the next stop starts on the navigation map
 * @param page
 * @returns Block position in the world the map shows; undefined without the line
 */
export async function playerLineStart(page: Page): Promise<{ x: number; z: number } | undefined> {
    return page.evaluate(() => {
        const tileSize = 512;
        let start: { x: number; z: number } | undefined;
        globalThis.__navMap?.eachLayer((layer) => {
            const line = layer as Partial<Pick<import('leaflet').Polyline, 'getLatLngs' | 'options'>>;
            if (line.options?.color !== '#22c55e' || !line.getLatLngs) { return; }
            const [first] = line.getLatLngs() as import('leaflet').LatLng[];
            if (first) { start = { x: first.lng + globalThis.__navMapCenterTileX * tileSize, z: -first.lat + globalThis.__navMapCenterTileZ * tileSize }; }
        });
        return start;
    });
}

/** A point of the navigation map, in its own coordinates */
interface MapPoint {
    lat: number;
    lng: number;
}

/**
 * The player's marker and the dotted line to the next stop on the navigation map
 * @param page
 * @returns Where the marker is drawn, where the line starts, and the line's Leaflet id (the same object keeps it)
 */
export async function playerMarkerAndLine(page: Page): Promise<{ marker?: MapPoint; lineStart?: MapPoint; lineId?: number }> {
    return page.evaluate(() => {
        const found: { marker?: { lat: number; lng: number }; lineStart?: { lat: number; lng: number }; lineId?: number } = {};
        globalThis.__navMap?.eachLayer((layer) => {
            const marker = layer as Partial<Pick<import('leaflet').Marker, 'getLatLng' | 'options'>>;
            if (marker.options?.icon?.options.className === 'nav-player-marker' && marker.getLatLng) {
                const { lat, lng } = marker.getLatLng();
                found.marker = { lat, lng };
                return;
            }
            const line = layer as Partial<Pick<import('leaflet').Polyline, 'getLatLngs' | 'options'>>;
            if (line.options?.color !== '#22c55e' || !line.getLatLngs) { return; }
            found.lineId = Reflect.get(layer, '_leaflet_id') as number;
            const [first] = line.getLatLngs() as import('leaflet').LatLng[];
            if (first) { found.lineStart = { lat: first.lat, lng: first.lng }; }
        });
        return found;
    });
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

/** Where a marker is drawn on the navigation map */
export interface DrawnMarker {
    /** Block coordinates in the world the map shows */
    x: number;
    z: number;
    /** World the map shows ('overworld' | 'the_nether') */
    mapWorld: string;
}

/**
 * Block positions of the markers drawn on the navigation map, read back from
 * Leaflet: the inverse of toLeafletCoordsRelative (512-block detail tiles).
 * @param page
 * @param markerClass - CSS class of the marker icons, e.g. 'nav-route-marker'
 */
export async function drawnMarkers(page: Page, markerClass: string): Promise<DrawnMarker[]> {
    return page.evaluate((cssClass) => {
        const tileSize = 512;
        const markers: { x: number; z: number; mapWorld: string }[] = [];
        globalThis.__navMap?.eachLayer((layer) => {
            const marker = layer as Partial<Pick<import('leaflet').Marker, 'getElement' | 'getLatLng'>>;
            if (!marker.getElement?.()?.classList.contains(cssClass) || !marker.getLatLng) { return; }
            const { lat, lng } = marker.getLatLng();
            markers.push({
                x: lng + globalThis.__navMapCenterTileX * tileSize,
                z: -lat + globalThis.__navMapCenterTileZ * tileSize,
                mapWorld: globalThis.__navMapWorld,
            });
        });
        return markers;
    }, markerClass);
}

/**
 * Expect a marker to be drawn (eventually) at a block position.
 * @param page
 * @param options
 * @param options.markerClass - CSS class of the marker icons
 * @param options.x
 * @param options.z
 * @param options.overworldEquivalent - Compare overworld-equivalent positions (nether × 8)
 * @param options.tolerance - Allowed distance in blocks (the player marker eases into place)
 */
export async function expectMarkerAt(page: Page, options: { markerClass: string; x: number; z: number; overworldEquivalent?: boolean; tolerance?: number }): Promise<void> {
    const { markerClass, x, z, overworldEquivalent = false, tolerance = 1 } = options;
    await expect.poll(async () => {
        const markers = await drawnMarkers(page, markerClass);
        return markers.some(marker => {
            const scale = overworldEquivalent && marker.mapWorld.includes('nether') ? 8 : 1;
            return Math.hypot(marker.x * scale - x, marker.z * scale - z) <= tolerance;
        });
    }, { message: `.${markerClass} drawn at (${x}, ${z})` }).toBe(true);
}