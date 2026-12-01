/**
 * Tile request budget of the navigation map (ADR-010): however the map is
 * panned and zoomed, each step only requests tiles near the view it shows,
 * and no tile is requested twice. Counts requests instead of timing them, so
 * the result does not depend on machine speed.
 */

import type { Page } from '@playwright/test';

import { mockShopData, openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';
import { createPlayerMock, setupPlayerApiMock } from './helpers/player-mocks';
import { TILE_ROUTE_PATTERN } from './helpers/test-config';
import { createEncodedTilePng, DETAIL_BPT, DETAIL_TILES_PER_OVERVIEW, DETAIL_ZOOM, parseTileUrl } from './helpers/tile-url';

const MAP = '#nav-dialog-map-container';

/** The map requests one tile beyond the view on each side, and rounds the view out to whole tiles */
const MARGIN_TILES = 2;

const SHOP_DATA = {
    data: [{
        location: '100.0, 64.0, 200.0',
        world: 'world',
        recipes: [{
            resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 },
            item1: { type: 'EMERALD', name: 'Emerald', amount: 10 },
            stock: 64,
        }],
    }],
};

/** Detail tiles (inclusive) that intersect one map view */
interface ViewTiles {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
}

interface TileTracker {
    /** Tile URLs in request order */
    readonly urls: string[];
    /** Requests not answered yet */
    pending: number;
}

/**
 * Record the detail tiles of every view the navigation map shows, from its
 * first `moveend` (the fit to the route) on.
 * @param page - Page
 */
async function recordNavMapViews(page: Page): Promise<void> {
    await page.addInitScript((tileSize: number) => {
        interface Bounds { getWest: () => number; getEast: () => number; getNorth: () => number; getSouth: () => number }
        interface MapLike { getBounds: () => Bounds; on: (event: string, listener: () => void) => void }
        const scope = globalThis as unknown as { __navViews: ViewTiles[]; __navMapCenterTileX?: number; __navMapCenterTileZ?: number };
        scope.__navViews = [];
        let current: MapLike | undefined;
        Object.defineProperty(globalThis, '__navMap', {
            configurable: true,
            get: () => current,
            set(map: MapLike) {
                current = map;
                map.on('moveend', () => {
                    const bounds = map.getBounds();
                    const centerX = scope.__navMapCenterTileX ?? 0;
                    const centerZ = scope.__navMapCenterTileZ ?? 0;
                    // Leaflet x grows east like block x; Leaflet y (lat) grows north, against block z
                    scope.__navViews.push({
                        minX: centerX + Math.floor(bounds.getWest() / tileSize),
                        maxX: centerX + Math.ceil(bounds.getEast() / tileSize) - 1,
                        minZ: centerZ + Math.floor(-bounds.getNorth() / tileSize),
                        maxZ: centerZ + Math.ceil(-bounds.getSouth() / tileSize) - 1,
                    });
                });
            },
        });
    }, DETAIL_BPT);
}

/**
 * Answer every tile request with a colour-coded tile and record its URL.
 * @param page - Page
 * @returns Live record of the tile requests
 */
async function trackTileRequests(page: Page): Promise<TileTracker> {
    const tracker: TileTracker = { urls: [], pending: 0 };
    await page.route(TILE_ROUTE_PATTERN, async route => {
        const tile = parseTileUrl(route.request().url());
        if (!tile) { await route.continue(); return; }
        tracker.urls.push(route.request().url());
        tracker.pending++;
        try {
            await route.fulfill({ status: 200, contentType: 'image/png', body: createEncodedTilePng(tile) });
        } finally {
            tracker.pending--;
        }
    });
    return tracker;
}

function viewCount(page: Page): Promise<number> {
    return page.evaluate(() => (globalThis as unknown as { __navViews: unknown[] }).__navViews.length);
}

/**
 * The views the map showed from a given one on.
 * @param page - Page
 * @param from - Index of the first view
 * @returns Detail tiles of each view
 */
function viewsSince(page: Page, from: number): Promise<ViewTiles[]> {
    return page.evaluate(start => (globalThis as unknown as { __navViews: ViewTiles[] }).__navViews.slice(start), from);
}

/**
 * Wait until every tile the map asked for is answered and decoded.
 * @param page - Page
 * @param tracker - Tile request record
 */
async function waitForTilesSettled(page: Page, tracker: TileTracker): Promise<void> {
    const state = async () => ({
        pending: tracker.pending,
        ...(await page.evaluate((selector) => {
            const images = [...document.querySelectorAll<HTMLImageElement>(`${selector} img.leaflet-image-layer`)];
            return { shown: images.length > 0, loading: images.filter(image => !image.complete).map(image => image.src) };
        }, MAP)),
    });
    await expect.poll(state, 'All requested tiles should be loaded').toEqual({ pending: 0, shown: true, loading: [] });
}

/**
 * Drag the map across its middle, away from the edges (overlays there take a
 * release as a click outside the map, which closes the dialog) and starting
 * where no marker is (a click on a stop marker completes the stop).
 * @param page - Page
 * @param fx - Horizontal distance as a fraction of the map width (-0.3 to 0.3)
 * @param fy - Vertical distance as a fraction of the map height (-0.3 to 0.3)
 */
async function dragMap(page: Page, fx: number, fy: number): Promise<void> {
    const box = await page.locator(MAP).boundingBox();
    if (!box) { throw new Error('Navigation map is not visible'); }
    const shifts = [[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]];
    const starts = shifts.map(([sx = 0, sy = 0]) => ({
        x: box.x + (0.5 - fx / 2 + sx) * box.width,
        y: box.y + (0.5 - fy / 2 + sy) * box.height,
    }));
    const start = await page.evaluate((points) => points.find(point =>
        !document.elementFromPoint(point.x, point.y)?.closest('.leaflet-marker-icon, .leaflet-control, .leaflet-interactive')
    ), starts);
    if (!start) { throw new Error('No free spot to drag the map from'); }
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + fx * box.width, start.y + fy * box.height, { steps: 5 });
    await page.mouse.up();
}

/**
 * Whether a tile lies within one of the views, widened by the margin.
 * @param url - Tile URL
 * @param views - Detail tiles of each view
 * @returns True when the tile is near a view
 */
function isNearAView(url: string, views: readonly ViewTiles[]): boolean {
    const tile = parseTileUrl(url);
    if (!tile) { return false; }
    // An overview tile spans a block of detail tiles
    const span = tile.zoom === DETAIL_ZOOM ? 1 : DETAIL_TILES_PER_OVERVIEW;
    const [minX, minZ] = [tile.tileX * span, tile.tileZ * span];
    const [maxX, maxZ] = [minX + span - 1, minZ + span - 1];
    return views.some(view =>
        maxX >= view.minX - MARGIN_TILES && minX <= view.maxX + MARGIN_TILES &&
        maxZ >= view.minZ - MARGIN_TILES && minZ <= view.maxZ + MARGIN_TILES);
}

/**
 * Every tile requested since a given request lies near a view shown since a given view.
 * Checked per step, so a large zoomed-out view cannot cover for a later zoomed-in one.
 * @param page - Page
 * @param tracker - Tile request record
 * @param since - First request and first view of the step
 * @param since.request - Index of the step's first tile request
 * @param since.view - Index of the step's first view
 */
async function expectTilesNearViews(page: Page, tracker: TileTracker, since: { request: number; view: number }): Promise<void> {
    const views = await viewsSince(page, since.view);
    const outside = tracker.urls.slice(since.request).filter(url => !isNearAView(url, views));
    expect(outside, 'Every tile should lie within a margin of a view shown in the same step').toEqual([]);
}

/**
 * Do something that moves the map, wait until it has stopped and its tiles
 * have loaded, and check the tiles it requested are near the new view.
 * @param page - Page
 * @param tracker - Tile request record
 * @param move - Action that pans or zooms the map
 */
async function moveMap(page: Page, tracker: TileTracker, move: () => Promise<void>): Promise<void> {
    const since = { request: tracker.urls.length, view: await viewCount(page) };
    await move();
    await expect.poll(() => viewCount(page), 'The map should finish moving').toBeGreaterThan(since.view);
    await waitForTilesSettled(page, tracker);
    await expectTilesNearViews(page, tracker, since);
}

async function openNavigationMap(page: Page): Promise<void> {
    await page.locator('.add-to-cart-btn').first().click();
    await page.locator('#open-cart').click();
    await page.locator('#tab-navigate').click();
    await page.locator('#player-name-input').fill('TestPlayer');
    await page.locator('#start-navigation').click();
    await expect(page.locator('#nav-dialog[open]')).toBeVisible();
    await expect(page.locator('.nav-player-marker')).toBeVisible();
}

test('panning and zooming the navigation map requests each tile once, only near the view', async ({ page }) => {
    await recordNavMapViews(page);
    await mockShopData(page, SHOP_DATA);
    await setupPlayerApiMock(page, createPlayerMock());
    const tracker = await trackTileRequests(page);
    await openApp(page);

    await openNavigationMap(page);
    await expect.poll(() => viewCount(page), 'The map should show its first view').toBeGreaterThan(0);
    await waitForTilesSettled(page, tracker);
    const initialRequests = tracker.urls.length;
    expect(initialRequests, 'Opening the map should request tiles').toBeGreaterThan(0);
    await expectTilesNearViews(page, tracker, { request: 0, view: 0 });

    // Leaflet's keyboard zoom: one level per key press (its buttons sit under the dialog's overlays)
    const zoomOut = { click: () => page.locator(MAP).press('Minus') };
    const zoomIn = { click: () => page.locator(MAP).press('Equal') };
    // A drag stops the map following the player; zoomed out far enough that a drag crosses
    // tiles, then back to a seen area, then overview only
    const moves: (() => Promise<void>)[] = [
        () => dragMap(page, 0.1, 0.1),
        () => zoomOut.click(),
        () => zoomOut.click(),
        () => zoomOut.click(),
        () => dragMap(page, 0.3, 0),
        () => dragMap(page, 0.3, 0),
        () => dragMap(page, 0, 0.3),
        () => dragMap(page, -0.3, -0.3),
        () => dragMap(page, -0.3, 0),
        () => zoomOut.click(),
        () => zoomOut.click(),
        () => dragMap(page, 0.3, 0.3),
        () => zoomIn.click(),
        () => zoomIn.click(),
    ];
    for (const [index, move] of moves.entries()) {
        await test.step(`move ${String(index + 1)}`, () => moveMap(page, tracker, move));
    }

    expect(tracker.urls.length, 'Moving the map should request more tiles').toBeGreaterThan(initialRequests);
    const repeated = tracker.urls.filter((url, index) => tracker.urls.indexOf(url) !== index);
    expect(repeated, 'No tile should be requested twice').toEqual([]);

});
