/**
 * The results map on a phone: the shop card and close button above the round
 * map, the label, legend and world toggle stacked under it. Nothing may cover
 * another part or the map, and the card's trades stay inside the card, also
 * with the larger text a phone's font setting gives.
 */

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './helpers/global-setup';
import { MOBILE_VIEWPORT, setupMockRoutes, showAllTrades, waitForAppReady, waitForShopMap } from './helpers/layout-fixtures';

interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The parts around the round map */
const PARTS = ['#map-shop-info', '#close-map', '#map-coords', '.map-legend', '#map-world-toggle'] as const;

/**
 * An element's box on the page
 * @param locator - The element
 * @returns Its edges
 */
async function boxOf(locator: Locator): Promise<Box> {
    const box = await locator.boundingBox();
    if (!box) { throw new Error(`${locator.toString()} is not shown`); }
    return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

/**
 * Measure the map, the parts around it and the card's trade rows
 * @param page - Playwright page
 * @returns Their boxes
 */
async function measure(page: Page) {
    const parts = [];
    for (const selector of PARTS) { parts.push({ selector, box: await boxOf(page.locator(selector)) }); }
    const rows = [];
    for (const row of await page.locator('.map-shop-results li').all()) { rows.push(await boxOf(row)); }
    return { map: await boxOf(page.locator('#map-container')), card: await boxOf(page.locator('#map-shop-info')), parts, rows };
}

/**
 * Whether two boxes overlap
 * @param a - One box
 * @param b - The other
 * @returns True when they share some area
 */
function overlaps(a: Box, b: Box): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * Whether a box reaches into the round map drawn in a square
 * @param box - The box
 * @param map - The map's square
 * @returns True when the box's nearest point to the centre is inside the circle
 */
function reachesIntoCircle(box: Box, map: Box): boolean {
    const radius = (map.right - map.left) / 2;
    const centerX = map.left + radius;
    const centerY = map.top + radius;
    const nearestX = Math.min(Math.max(centerX, box.left), box.right);
    const nearestY = Math.min(Math.max(centerY, box.top), box.bottom);
    return Math.hypot(nearestX - centerX, nearestY - centerY) < radius;
}

// The phone's own text size: the default, and a larger font setting
for (const { label, rootFontSize } of [{ label: '', rootFontSize: undefined }, { label: ', 22px text', rootFontSize: 22 }]) {
    test.describe(`Results map on a phone${label}`, () => {
        test.beforeEach(async ({ page }) => {
            await setupMockRoutes(page);
            await page.setViewportSize(MOBILE_VIEWPORT);
            await page.goto('./');
            await waitForAppReady(page);
            if (rootFontSize) { await page.addStyleTag({ content: `html { font-size: ${String(rootFontSize)}px }` }); }
            await showAllTrades(page);
            // The overworld shop: three results, and shops in two other worlds for the toggle
            await page.locator('.trade-row', { hasText: 'Firework' }).locator('.distance').click();
            await waitForShopMap(page);
            await expect(page.locator('.map-shop-results li')).toHaveCount(3);
            await expect(page.locator('#map-world-toggle')).toBeVisible();
            await expect(page.locator('#map-coords')).toHaveText('Overworld: -7374, 69, -1772');
        });

        test('keeps the card, close button, label, legend and world toggle apart and off the map', async ({ page }) => {
            const { map, parts } = await measure(page);
            const viewport = MOBILE_VIEWPORT;
            for (const [index, { selector, box }] of parts.entries()) {
                expect(reachesIntoCircle(box, map), `${selector} covers the map`).toBe(false);
                expect(box.left >= 0 && box.top >= 0 && box.right <= viewport.width && box.bottom <= viewport.height, `${selector} leaves the screen`).toBe(true);
                for (const other of parts.slice(index + 1)) {
                    expect(overlaps(box, other.box), `${selector} overlaps ${other.selector}`).toBe(false);
                }
            }
        });

        test('keeps the shop\'s trades inside its card', async ({ page }) => {
            const { card, rows } = await measure(page);
            for (const row of rows) {
                expect(row.left).toBeGreaterThanOrEqual(card.left);
                expect(row.right).toBeLessThanOrEqual(card.right);
            }
        });
    });
}
