/**
 * The navigation map as I use it (ADR-060): any gesture of mine hands it over
 * from following the player, away from the Route view it neither moves nor
 * loads tiles, and the stops' markers are updated in place.
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { DETAIL_ZOOM, isTileRequestUrl, tilePathFragment } from '../../tests/helpers/tile-url';
import { Then, When } from './fixtures';
import { appliedPlayerPosition, waitForPlayerPosition } from './helpers/navigation';
import { waitForAnimationFrames } from './helpers/page';

const SELECTOR_NAV_MAP_CONTAINER = '#nav-dialog-map-container';
/** Blocks along a detail tile */
const DETAIL_TILE_BLOCKS = 512;

/** The zoom I chose, per page */
const chosenZooms = new WeakMap<Page, number>();
/** Tile requests since I left the Route view, per page */
const tilesSinceLeaving = new WeakMap<Page, string[]>();

/**
 * Current zoom of the navigation map
 * @param page
 */
async function navMapZoom(page: Page): Promise<number> {
    return await page.evaluate(() => globalThis.__navMap?.getZoom()) ?? Number.NaN;
}

/**
 * Wait until the map zoomed out from where it was, and keep that zoom as the one I chose
 * @param page
 * @param before - Zoom before the gesture
 */
async function keepZoomedOut(page: Page, before: number): Promise<void> {
    await expect.poll(() => navMapZoom(page), { message: 'the navigation map zooms out' }).toBeLessThan(before);
    chosenZooms.set(page, await navMapZoom(page));
}

When('I zoom the navigation map out with the {string} key', async ({ page }, key: string) => {
    const before = await navMapZoom(page);
    await page.locator(SELECTOR_NAV_MAP_CONTAINER).focus();
    await page.keyboard.press(key === '-' ? 'Minus' : key);
    await keepZoomedOut(page, before);
});

When('I zoom the navigation map out with the mouse wheel', async ({ page }) => {
    const before = await navMapZoom(page);
    const box = await page.locator(SELECTOR_NAV_MAP_CONTAINER).boundingBox();
    if (!box) { throw new Error('The navigation map is not shown'); }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await keepZoomedOut(page, before);
});

Then('the map keeps the zoom I chose while the player moves', async ({ page, playerMock }) => {
    const position = await appliedPlayerPosition(page);
    if (!position) { throw new Error('No player position yet'); }
    const next = { x: position.x + 20, z: position.z };
    playerMock.setPosition(next.x, next.z);
    await waitForPlayerPosition(page, next);
    // Following would set the zoom from the altitude on the next frames
    await waitForAnimationFrames(page);
    expect(await navMapZoom(page)).toBe(chosenZooms.get(page));
});

Then('the player marker is on the map at once', async ({ page }) => {
    // The clock is paused: no new position can come, the new map drew the player itself
    await expect(page.locator('.nav-player-marker')).toHaveCount(1);
});

When(String.raw`I leave the Route view while the player walks to \({int}, {int})`, async ({ page, playerMock }, x: number, z: number) => {
    const tiles: string[] = [];
    tilesSinceLeaving.set(page, tiles);
    page.on('request', (request) => {
        if (isTileRequestUrl(request.url())) { tiles.push(request.url()); }
    });
    await page.locator('#view-tab-trades').click();
    await expect(page.locator('#nav-dialog')).toBeHidden();
    playerMock.setPosition(x, z);
    await waitForPlayerPosition(page, { x, z });
    await waitForAnimationFrames(page);
});

Then('the hidden map requested no tiles', async ({ page }) => {
    expect(tilesSinceLeaving.get(page)).toEqual([]);
});

Then(String.raw`the map loads the tiles around \({int}, {int})`, async ({ page }, x: number, z: number) => {
    const tile = tilePathFragment({ world: 'overworld', zoom: DETAIL_ZOOM, tileX: Math.floor(x / DETAIL_TILE_BLOCKS), tileZ: Math.floor(z / DETAIL_TILE_BLOCKS) });
    await expect.poll(() => tilesSinceLeaving.get(page)?.some(url => url.endsWith(tile)), { message: `${tile} requested` }).toBe(true);
});

/**
 * The element of the stop marker at a block position of the overworld map
 * @param page
 * @param x
 * @param z
 * @returns Its centre on screen and its number; undefined when no marker is there
 */
async function stopMarkerAt(page: Page, x: number, z: number): Promise<{ x: number; y: number; text: string } | undefined> {
    return page.evaluate(({ blockX, blockZ }) => {
        const tileSize = 512;
        let found: { x: number; y: number; text: string } | undefined;
        globalThis.__navMap?.eachLayer((layer) => {
            const marker = layer as Partial<Pick<import('leaflet').Marker, 'getElement' | 'getLatLng'>>;
            const element = marker.getElement?.();
            if (!element?.classList.contains('nav-route-marker') || !marker.getLatLng) { return; }
            const { lat, lng } = marker.getLatLng();
            if (Math.round(lng + globalThis.__navMapCenterTileX * tileSize) !== blockX || Math.round(-lat + globalThis.__navMapCenterTileZ * tileSize) !== blockZ) { return; }
            const box = element.getBoundingClientRect();
            found = { x: box.left + box.width / 2, y: box.top + box.height / 2, text: element.textContent.trim() };
        });
        return found;
    }, { blockX: x, blockZ: z });
}

When(String.raw`I move the keyboard focus to the stop marker at \({int}, {int})`, async ({ page }, x: number, z: number) => {
    const marker = await stopMarkerAt(page, x, z);
    if (!marker) { throw new Error(`No stop marker at (${x}, ${z})`); }
    // Leaflet makes a marker focusable; Tab would reach it after the map's other controls
    await page.evaluate(({ left, top }) => {
        const element = document.elementFromPoint(left, top)?.closest<HTMLElement>('.nav-route-marker');
        element?.focus();
    }, { left: marker.x, top: marker.y });
    await expect(page.locator('#nav-dialog-map-container .leaflet-tooltip')).toBeVisible();
});

Then(String.raw`the stop marker at \({int}, {int}) shows the number {int}`, async ({ page }, x: number, z: number, number: number) => {
    await expect.poll(async () => {
        const marker = await stopMarkerAt(page, x, z);
        return marker?.text;
    }, { message: `the stop at (${x}, ${z}) is number ${number}` }).toBe(String(number));
});

Then('it still has the focus and its tooltip', async ({ page }) => {
    await expect(page.locator('#nav-dialog-map-container .nav-route-marker:focus')).toHaveCount(1);
    await expect(page.locator('#nav-dialog-map-container .leaflet-tooltip')).toBeVisible();
});
