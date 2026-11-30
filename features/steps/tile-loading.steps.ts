/**
 * Step definitions for tile loading scenarios: which tiles the navigation map
 * requests from the map server, what happens when the server has none, and
 * that detail tiles render above the overview whatever order they load in.
 */
import type { Page, Route } from '@playwright/test';
import { expect } from '@playwright/test';

import { setupPlayerApiMock } from '../../tests/helpers/player-mocks';
import { mockConfigRoute, TILE_ROUTE_PATTERN } from '../../tests/helpers/test-config';
import { fulfillMissingTile } from '../../tests/helpers/tile-map-mocks';
import {
    createEncodedTilePng,
    DETAIL_BPT,
    DETAIL_ZOOM,
    OVERVIEW_BPT,
    OVERVIEW_ZOOM,
    type ParsedTileUrl,
    parseTileUrl,
    parseTileUrls,
    tilePathFragment,
} from '../../tests/helpers/tile-url';
import { Given, Then, When } from './fixtures';
import { startNavigation, waitForPlayerPolls, waitForPlayerPosition } from './helpers/navigation';

// ============================================================================
// Test data with controlled shop locations
// ============================================================================

const MOCK_SHOP_DATA = {
    data: [
        {
            shopName: 'Origin Overworld Shop',
            shopOwner: 'TestOwner',
            location: '100.0, 64.0, 200.0',  // Near origin, detail tile (0, 0)
            world: 'World',
            recipes: [{
                resultItem: { type: 'EMERALD', name: 'Emerald', amount: 1 },
                item1: { type: 'DIAMOND', name: 'Diamond', amount: 1 },
                stock: 10
            }]
        },
        {
            shopName: 'Nether Shop',
            shopOwner: 'NetherOwner',
            location: '100.0, 80.0, 50.0',
            world: 'World_nether',
            recipes: [{
                resultItem: { type: 'NETHERITE_SCRAP', name: 'Netherite Scrap', amount: 1 },
                item1: { type: 'GOLD_INGOT', name: 'Gold', amount: 8 },
                stock: 5
            }]
        },
        {
            shopName: 'Far Away Shop',
            shopOwner: 'FarOwner',
            location: '50000.0, 64.0, 50000.0',
            world: 'World',
            recipes: [{
                resultItem: { type: 'IRON_INGOT', name: 'Iron', amount: 16 },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 1 },
                stock: 64
            }]
        }
    ]
};

/** Brightness (mean of RGB) separating bright detail tiles from dark overview tiles */
const DETAIL_BRIGHTNESS = 150;

/** Artificial server delays for the z-order race: the overview arrives last */
const DETAIL_DELAY_MS = 100;
const OVERVIEW_DELAY_MS = 600;

const SELECTOR_NAV_MAP_CONTAINER = '#nav-dialog-map-container';
const SELECTOR_DETAIL_OVERLAYS = `${SELECTOR_NAV_MAP_CONTAINER} .leaflet-tilesDetail-pane img`;
const SELECTOR_OVERVIEW_OVERLAYS = `${SELECTOR_NAV_MAP_CONTAINER} .leaflet-tilesOverview-pane img`;
const SELECTOR_ALL_OVERLAYS = `${SELECTOR_NAV_MAP_CONTAINER} .leaflet-image-layer`;

// ============================================================================
// Mocked map server
// ============================================================================

/** What the mocked map server has seen and how it answers */
interface TileServer {
    /** Every tile URL requested, in order */
    requests: string[];
    /** Number of requests answered so far */
    answered: number;
    /** Tiles answered with an empty body, like the real server for unrendered tiles */
    isMissing: (tile: ParsedTileUrl) => boolean;
    delayMs: (tile: ParsedTileUrl) => number;
    /** Request count recorded by a step, for "no more requests" checks */
    recordedCount?: number;
    /** Easternmost detail tile column of the first view */
    firstViewMaxTileX?: number;
}

const tileServers = new WeakMap<Page, TileServer>();

/**
 * The mocked map server of a page.
 * @param page
 */
function tileServerOf(page: Page): TileServer {
    const server = tileServers.get(page);
    if (!server) { throw new Error('The tile server mock is not set up'); }
    return server;
}

/**
 * Parsed tile requests at one server zoom.
 * @param page
 * @param zoom
 */
function requestedTiles(page: Page, zoom: number): ParsedTileUrl[] {
    return parseTileUrls(tileServerOf(page).requests).filter(tile => tile.zoom === zoom);
}

/**
 * Mock the map server: every tile request is recorded and answered with a
 * colour-coded PNG, except tiles the scenario declared missing.
 * @param page
 */
async function mockTileServer(page: Page): Promise<void> {
    const server: TileServer = { requests: [], answered: 0, isMissing: () => false, delayMs: () => 0 };
    tileServers.set(page, server);

    await page.route(TILE_ROUTE_PATTERN, async (route: Route) => {
        const url = route.request().url();
        server.requests.push(url);
        const tile = parseTileUrl(url);
        if (!tile || server.isMissing(tile)) {
            await fulfillMissingTile(route);
        } else {
            const delay = server.delayMs(tile);
            // Simulated server latency, not a test wait
            if (delay > 0) { await new Promise(resolve => setTimeout(resolve, delay)); }
            await route.fulfill({ status: 200, contentType: 'image/png', body: createEncodedTilePng(tile) });
        }
        server.answered++;
    });
}

// ============================================================================
// GIVEN Steps
// ============================================================================

Given('the tile loading test app is configured', async ({ page, playerMock }) => {
    await mockTileServer(page);
    await mockConfigRoute(page);
    await page.route('**/data.json', async (route: Route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_SHOP_DATA) });
    });
    await setupPlayerApiMock(page, playerMock);

    await page.goto('/');
    await expect(page.locator('.trade-row').first()).toBeVisible();
});

Given('the map server has no detail tiles', async ({ page }) => {
    tileServerOf(page).isMissing = tile => tile.zoom === DETAIL_ZOOM;
});

Given('overview tiles are delayed to load after detail', async ({ page }) => {
    tileServerOf(page).delayMs = tile => (tile.zoom === DETAIL_ZOOM ? DETAIL_DELAY_MS : OVERVIEW_DELAY_MS);
});

// ============================================================================
// WHEN Steps
// ============================================================================

/**
 * Add the trade whose result matches a text to the cart and start navigation.
 * @param page
 * @param resultName
 */
async function openNavigationMapWithItem(page: Page, resultName: string): Promise<void> {
    const row = page.locator('.trade-row').filter({ has: page.locator('.result-name', { hasText: resultName }) }).first();
    await row.locator('.add-to-cart-btn').click();
    await startNavigation(page);
}

When('I open the navigation map with an overworld item', async ({ page }) => {
    await openNavigationMapWithItem(page, 'Emerald');
});

When('I open the navigation map with a nether item', async ({ page }) => {
    await openNavigationMapWithItem(page, 'Netherite');
});

When('I open the navigation map with a far-away shop item', async ({ page }) => {
    await openNavigationMapWithItem(page, 'Iron');
});

Given('the navigation map is open with an overworld item', async ({ page }) => {
    await openNavigationMapWithItem(page, 'Emerald');
    await expect.poll(() => requestedTiles(page, DETAIL_ZOOM).length, { message: 'detail tiles requested' }).toBeGreaterThan(0);
});

/**
 * Wait until every requested tile has been answered and decoded (or failed).
 * @param page
 */
async function waitForTilesLoaded(page: Page): Promise<void> {
    const server = tileServerOf(page);
    await expect.poll(async () => {
        if (server.requests.length === 0 || server.answered < server.requests.length) { return false; }
        return page.evaluate((selector) =>
            [...document.querySelectorAll<HTMLImageElement>(selector)].every(img => img.complete), SELECTOR_ALL_OVERLAYS);
    }, { message: 'every requested tile answered and decoded' }).toBe(true);
}

When('all requested tiles have loaded', async ({ page }) => {
    await waitForTilesLoaded(page);
    const server = tileServerOf(page);
    server.recordedCount = server.requests.length;
});

When('I pan the map far to the east', async ({ page }) => {
    const server = tileServerOf(page);
    server.firstViewMaxTileX = Math.max(...requestedTiles(page, DETAIL_ZOOM).map(tile => tile.tileX));

    const box = await page.locator(SELECTOR_NAV_MAP_CONTAINER).boundingBox();
    if (!box) { throw new Error('Could not get map container bounding box'); }
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    // Dragging the map to the left moves the view east
    for (let drag = 0; drag < 3; drag++) {
        await page.mouse.move(centerX + box.width / 3, centerY);
        await page.mouse.down();
        await page.mouse.move(centerX - box.width / 3, centerY, { steps: 10 });
        await page.mouse.up();
    }
});

When('I zoom the map out to level {int}', async ({ page }, level: number) => {
    // Follow mode sets the zoom from the player's altitude; zooming by hand needs manual mode
    const followToggle = page.locator('#nav-follow-toggle');
    if (await followToggle.getAttribute('data-mode') === 'follow') {
        await followToggle.click();
        await expect(followToggle).toHaveAttribute('data-mode', 'manual');
    }
    const zoom = async () => await page.evaluate(() => globalThis.__navMap?.getZoom()) ?? level;
    await page.locator(`${SELECTOR_NAV_MAP_CONTAINER}.leaflet-container`).focus();
    for (let current = await zoom(); current > level; current = await zoom()) {
        // Leaflet's keyboard zoom: '-' zooms out one level
        await page.keyboard.press('Minus');
        await expect.poll(zoom, { message: 'navigation map zoom' }).toBeLessThan(current);
    }
    await expect.poll(zoom, { message: 'navigation map zoom' }).toBe(level);
    await waitForTilesLoaded(page);
});

When(String.raw`the tile test player moves to \({int}, {int})`, async ({ page, playerMock }, x: number, z: number) => {
    playerMock.setPosition(x, z);
    await waitForPlayerPosition(page, { x, z });
});

// ============================================================================
// THEN Steps
// ============================================================================

Then('detail level tiles should be requested', async ({ page }) => {
    await expect.poll(() => requestedTiles(page, DETAIL_ZOOM).length, { message: 'detail tiles requested' }).toBeGreaterThan(0);
});

Then('overview level tiles should be requested', async ({ page }) => {
    await expect.poll(() => requestedTiles(page, OVERVIEW_ZOOM).length, { message: 'overview tiles requested' }).toBeGreaterThan(0);
});

Then('overworld tile requests should be made', async ({ page }) => {
    await expect.poll(() => parseTileUrls(tileServerOf(page).requests).filter(tile => tile.world === 'overworld').length)
        .toBeGreaterThan(0);
});

Then('no nether tile requests should be made', async ({ page }) => {
    const netherTiles = parseTileUrls(tileServerOf(page).requests).filter(tile => tile.world === 'the_nether');
    expect(netherTiles, 'nether tiles requested on the unified overworld map').toHaveLength(0);
});

Then('nether shop markers should be visible', async ({ page }) => {
    await expect(page.locator('.nav-route-marker--nether').first()).toBeVisible();
});

Then('no tile should be requested again during the next player updates', async ({ page }) => {
    const server = tileServerOf(page);
    const { recordedCount } = server;
    if (recordedCount === undefined) { throw new Error('The settled request count was not recorded'); }
    await waitForPlayerPolls(page);
    expect(server.requests.slice(recordedCount), 'tiles requested after the map settled').toEqual([]);
});

/**
 * Expect the detail and overview tiles containing a block position to have been requested.
 * @param page
 * @param x
 * @param z
 */
async function expectTilesRequestedAround(page: Page, x: number, z: number): Promise<void> {
    const fragments = [
        tilePathFragment({ world: 'overworld', zoom: DETAIL_ZOOM, tileX: Math.floor(x / DETAIL_BPT), tileZ: Math.floor(z / DETAIL_BPT) }),
        tilePathFragment({ world: 'overworld', zoom: OVERVIEW_ZOOM, tileX: Math.floor(x / OVERVIEW_BPT), tileZ: Math.floor(z / OVERVIEW_BPT) }),
    ];
    await expect.poll(
        () => fragments.filter(fragment => !tileServerOf(page).requests.some(url => url.includes(fragment))),
        { message: `tiles around (${x}, ${z}) requested` }
    ).toEqual([]);
}

Then(String.raw`tiles containing the block position \({int}, {int}\) should be requested at both levels`, async ({ page }, x: number, z: number) => {
    await expectTilesRequestedAround(page, x, z);
});

Then('the tiles around the player should be requested at both levels', async ({ page, playerMock }) => {
    await expectTilesRequestedAround(page, playerMock.state.position.x, playerMock.state.position.z);
});

Then('detail tiles east of the first view should be requested', async ({ page }) => {
    const { firstViewMaxTileX } = tileServerOf(page);
    if (firstViewMaxTileX === undefined) { throw new Error('The first view was not recorded'); }
    await expect.poll(() => Math.max(...requestedTiles(page, DETAIL_ZOOM).map(tile => tile.tileX)), {
        message: 'easternmost requested detail tile column',
    }).toBeGreaterThan(firstViewMaxTileX);
});

// ============================================================================
// Missing tiles - the server answers 200 with an empty body
// ============================================================================

Then('no detail tile should remain on the map', async ({ page }) => {
    // The failed image decode is reported asynchronously, so wait until the overlays are gone
    await expect(page.locator(SELECTOR_DETAIL_OVERLAYS)).toHaveCount(0);
});

/**
 * Count the tile overlays matching a selector that decoded (or failed to decode).
 * @param page
 * @param selector
 * @param decoded - Count decoded images when true, broken or pending ones when false
 */
async function countOverlays(page: Page, selector: string, decoded: boolean): Promise<number> {
    return page.evaluate(({ cssSelector, wantDecoded }) => {
        const images = [...document.querySelectorAll<HTMLImageElement>(cssSelector)];
        return images.filter(img => (img.complete && img.naturalWidth > 0) === wantDecoded).length;
    }, { cssSelector: selector, wantDecoded: decoded });
}

Then('overview tiles should be displayed on the map', async ({ page }) => {
    await expect.poll(() => countOverlays(page, SELECTOR_OVERVIEW_OVERLAYS, true)).toBeGreaterThan(0);
});

Then('no broken tile image should remain on the map', async ({ page }) => {
    await expect.poll(() => countOverlays(page, SELECTOR_ALL_OVERLAYS, false)).toBe(0);
});

// ============================================================================
// Z-order - checked on the rendered pixels
// ============================================================================

/**
 * Brightness of the rendered navigation map just off its centre (clear of the markers).
 *
 * Tiles come from another origin, so their pixels cannot be read through a
 * canvas; a screenshot of the map is decoded in the page instead.
 * @param page
 */
async function renderedMapBrightness(page: Page): Promise<number> {
    const screenshot = await page.locator(SELECTOR_NAV_MAP_CONTAINER).screenshot();
    return page.evaluate(async (base64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${base64}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const context = canvas.getContext('2d');
        if (!context) { return 0; }
        context.drawImage(img, 0, 0);
        const [r = 0, g = 0, b = 0] = context.getImageData(Math.floor(img.width / 2) + 50, Math.floor(img.height / 2) + 50, 1, 1).data;
        return (r + g + b) / 3;
    }, screenshot.toString('base64'));
}

Then('the rendered map should show detail tile brightness', async ({ page }) => {
    await expect.poll(() => renderedMapBrightness(page), { message: 'brightness of the rendered map' })
        .toBeGreaterThanOrEqual(DETAIL_BRIGHTNESS);
});
