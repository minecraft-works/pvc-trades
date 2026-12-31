/**
 * Step definitions for Double map view (side-by-side Overworld + Nether)
 * and configurable world-dependent max zoom-out limits.
 */
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { mockConfigRoute, TEST_APP_CONFIG } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';

const PRIMARY_PANE = '#map-container';
const SECONDARY_PANE = '#map-container-secondary';

/**
 * Center coordinates of a locator in viewport pixels
 * @param locator - Target locator
 * @returns Center `{ x, y }`
 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
    const box = await locator.boundingBox();
    if (!box) { throw new Error('Element has no bounding box'); }
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

Given('the config omits worldMaxSpan', async ({ page }) => {
    const { baseUrl, playerRefreshMs } = TEST_APP_CONFIG.squaremap;
    await mockConfigRoute(page, {
        squaremap: { baseUrl, playerRefreshMs },
    });
});

Then('the map should show both Overworld and Nether panes side by side', async ({ page }) => {
    const primary = page.locator(PRIMARY_PANE);
    const secondary = page.locator(SECONDARY_PANE);
    await expect(primary).toBeVisible();
    await expect(secondary).toBeVisible();
    await expect.poll(async () => {
        const [a, b] = await Promise.all([primary.boundingBox(), secondary.boundingBox()]);
        if (!a || !b) { return false; }
        return b.x >= a.x + a.width - 2 && Math.abs(a.y - b.y) <= 2;
    }).toBe(true);
});

Then('the map should stack Overworld and Nether panes vertically', async ({ page }) => {
    const primary = page.locator(PRIMARY_PANE);
    const secondary = page.locator(SECONDARY_PANE);
    await expect(primary).toBeVisible();
    await expect(secondary).toBeVisible();
    await expect.poll(async () => {
        const [a, b] = await Promise.all([primary.boundingBox(), secondary.boundingBox()]);
        if (!a || !b) { return false; }
        return b.y >= a.y + a.height - 2 && Math.abs(a.x - b.x) <= 2;
    }).toBe(true);
});

Then('the Nether pane should be hidden', async ({ page }) => {
    await expect(page.locator(SECONDARY_PANE)).toBeHidden();
});

Then('the Overworld pane should show player marker for {string}', async ({ page }, name: string) => {
    const marker = page.locator(`#map-pane-primary [data-player="${name}"]:visible`).first();
    await expect(marker).toBeVisible();
});

Then('the Nether pane should show player marker for {string}', async ({ page }, name: string) => {
    const marker = page.locator(`#map-pane-secondary [data-player="${name}"]:visible`).first();
    await expect(marker).toBeVisible();
});

When('I close the map layers menu', async ({ page }) => {
    const toggle = page.locator('#map-layers .map-layers-toggle');
    if (await toggle.getAttribute('aria-expanded') === 'true') { await toggle.click(); }
    await expect(page.locator('#map-layers-panel')).toBeHidden();
});

Then('the map bottom coords should show both Overworld and Nether coordinates', async ({ page }) => {
    const coords = page.locator('#map-coords');
    await expect(coords).toBeVisible();
    await expect(coords).toHaveText(/^Overworld: -?\d+, -?\d+ · Nether: -?\d+, -?\d+$/u);
});

Then('the Overworld pane should show the shadow cursor', async ({ page }) => {
    await expect(page.locator('#map-pane-primary .map-shadow-cursor')).toBeVisible();
});

Then('the Nether pane should show the shadow cursor', async ({ page }) => {
    await expect(page.locator('#map-pane-secondary .map-shadow-cursor')).toBeVisible();
});

When('I zoom the Overworld pane', async ({ page }) => {
    const { x, y } = await centerOf(page.locator(PRIMARY_PANE));
    const before = await page.evaluate(() => (globalThis as unknown as { __leafletMap?: { getZoom: () => number } }).__leafletMap?.getZoom());
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -120);
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { __leafletMap?: { getZoom: () => number } }).__leafletMap?.getZoom())).not.toBe(before);
});

When('I hover over the center of the Overworld pane', async ({ page }) => {
    const { x, y } = await centerOf(page.locator(PRIMARY_PANE));
    await page.mouse.move(x, y);
});

When('I hover over the center of the Nether pane', async ({ page }) => {
    const { x, y } = await centerOf(page.locator(SECONDARY_PANE));
    await page.mouse.move(x, y);
});

When('I right-click the center of the Nether pane', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const { x, y } = await centerOf(page.locator(SECONDARY_PANE));
    await page.mouse.click(x, y, { button: 'right' });
});

When('I tap the center of the Nether pane', async ({ page }) => {
    const { x, y } = await centerOf(page.locator(SECONDARY_PANE));
    await page.touchscreen.tap(x, y);
});

/**
 * Click the first visible shop dot whose center lies inside `paneSelector`
 * @param page - Playwright page
 * @param paneSelector - Map container selector
 */
async function clickVisibleDotIn(page: Page, paneSelector: string): Promise<void> {
    const pane = page.locator(paneSelector);
    const paneBox = await pane.boundingBox();
    if (!paneBox) { throw new Error(`No bounding box for ${paneSelector}`); }
    const dots = page.locator(`${paneSelector} .shop-dot-marker:not(.shop-dot-marker--hidden)`);
    await expect(dots.first()).toBeVisible();
    const count = await dots.count();
    for (let index = 0; index < count; index++) {
        const dot = dots.nth(index);
        const box = await dot.boundingBox();
        if (!box) { continue; }
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        if (cx >= paneBox.x && cx <= paneBox.x + paneBox.width && cy >= paneBox.y && cy <= paneBox.y + paneBox.height) {
            await dot.click();
            return;
        }
    }
    throw new Error(`No shop dot visible within ${paneSelector}`);
}

When('I click the first shop dot in the Overworld pane', async ({ page }) => {
    await clickVisibleDotIn(page, PRIMARY_PANE);
});

When('I click the first shop dot in the Nether pane', async ({ page }) => {
    await clickVisibleDotIn(page, SECONDARY_PANE);
});

Then('the Overworld pane should have a selected shop pin', async ({ page }) => {
    await expect(page.locator(`${PRIMARY_PANE} .leaflet-pin-marker`)).toHaveCSS('opacity', '1');
});

Then('the Overworld pane should have no selected shop pin', async ({ page }) => {
    await expect(page.locator(`${PRIMARY_PANE} .leaflet-pin-marker`)).toHaveCSS('opacity', '0');
});

Then('the Nether pane should have a selected shop pin', async ({ page }) => {
    await expect(page.locator(`${SECONDARY_PANE} .leaflet-pin-marker`)).toHaveCSS('opacity', '1');
});

Then('both map panes should fill the entire viewport', async ({ page }) => {
    const viewport = page.viewportSize();
    if (!viewport) { throw new Error('No viewport size'); }
    await expect.poll(async () => {
        const [a, b] = await Promise.all([page.locator(PRIMARY_PANE).boundingBox(), page.locator(SECONDARY_PANE).boundingBox()]);
        if (!a || !b) { return false; }
        const left = Math.min(a.x, b.x);
        const top = Math.min(a.y, b.y);
        const right = Math.max(a.x + a.width, b.x + b.width);
        const bottom = Math.max(a.y + a.height, b.y + b.height);
        return Math.abs(left) <= 1 && Math.abs(top) <= 1
            && Math.abs(right - viewport.width) <= 2
            && Math.abs(bottom - viewport.height) <= 2;
    }).toBe(true);
});

Then('the Overworld minZoom should be lower than the Nether minZoom', async ({ page }) => {
    const overworldMinZoom = await page.evaluate(() => (globalThis as unknown as { __leafletMap?: { getMinZoom: () => number } }).__leafletMap?.getMinZoom());
    expect(overworldMinZoom).toBeDefined();
    await page.locator('#map-world-toggle[aria-label*="Nether"]').click();
    await expect.poll(async () => {
        const netherMinZoom = await page.evaluate(() => (globalThis as unknown as { __leafletMap?: { getMinZoom: () => number } }).__leafletMap?.getMinZoom());
        return netherMinZoom !== undefined && overworldMinZoom !== undefined && overworldMinZoom < netherMinZoom;
    }).toBe(true);
});

When('I zoom the Overworld pane to detail level and pan far away', async ({ page }) => {
    await page.evaluate(() => {
        const map = (globalThis as unknown as { __leafletMap?: { setView: (c: [number, number], z: number, o?: { animate: boolean }) => void } }).__leafletMap;
        map?.setView([0, 0], 0, { animate: false });
    });
    const detailTiles = page.locator(`${PRIMARY_PANE} .leaflet-tilesLevel4-pane img.leaflet-image-layer`);
    await expect.poll(() => detailTiles.count()).toBeGreaterThan(0);
    await page.evaluate(() => {
        const imgs = [...document.querySelectorAll<HTMLImageElement>('#map-pane-primary .leaflet-tilesLevel4-pane img.leaflet-image-layer')];
        (globalThis as unknown as { __initialDetailTileSrcs?: string[] }).__initialDetailTileSrcs = imgs.map(img => img.src);
        const map = (globalThis as unknown as { __leafletMap?: { setView: (c: [number, number], z: number, o?: { animate: boolean }) => void } }).__leafletMap;
        // Move 25,000 blocks east at detail zoom so every earlier detail tile is far outside the padded viewport
        map?.setView([0, 25_000], 0, { animate: false });
    });
});

function earlierDetailTilesPruned(): boolean {
    const initial = new Set((globalThis as unknown as { __initialDetailTileSrcs?: string[] }).__initialDetailTileSrcs);
    if (initial.size === 0) { return false; }
    const images = document.querySelectorAll<HTMLImageElement>('#map-pane-primary .leaflet-tilesLevel4-pane img.leaflet-image-layer');
    if (images.length === 0) { return false; }
    for (const img of images) {
        if (initial.has(img.src)) { return false; }
    }
    return true;
}

Then('the Overworld pane should have pruned its earlier detail tiles', async ({ page }) => {
    await expect.poll(() => page.evaluate(earlierDetailTilesPruned)).toBe(true);
});

Then('the Nether pane should still be visible', async ({ page }) => {
    await expect(page.locator(SECONDARY_PANE)).toBeVisible();
});
