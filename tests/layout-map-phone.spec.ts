/**
 * The Map view on a phone: the shop card at the top of the
 * map, the label, legend and world toggle stacked at its foot. No part may
 * cover another or leave the map, and the card's trades stay inside the card,
 * also with the larger text a phone's font setting gives.
 */

import type { Locator, Page } from '@playwright/test';

import { expect, test } from './helpers/global-setup';
import { MOBILE_VIEWPORT, setupMockRoutes, showAllTrades, waitForAppReady, waitForShopMap } from './helpers/layout-fixtures';

interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The parts on the map */
const PARTS = ['#map-shop-info', '#map-coords', '.map-legend', '#map-world-toggle'] as const;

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
 * Whether a box lies within another
 * @param box - The box
 * @param outer - The box it should be in
 * @returns True when it is
 */
function isWithin(box: Box, outer: Box): boolean {
    return box.left >= outer.left && box.top >= outer.top && box.right <= outer.right && box.bottom <= outer.bottom;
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
            // Open the Map view, switch to Overworld, and select its shop (three results, and shops in two other worlds for the toggle)
            await page.locator('#view-tab-map').click();
            await waitForShopMap(page);
            await page.locator('#map-world-toggle', { hasText: 'Overworld' }).click();
            await page.locator('#map-container .shop-dot-marker:not(.shop-dot-marker--hidden)').first().click();
            await expect(page.locator('.map-shop-results li')).toHaveCount(3);
            await expect(page.locator('#map-world-toggle')).toBeVisible();
            await expect(page.locator('#map-coords')).toHaveText('Overworld: -7374, 69, -1772');
        });

        test('keeps the card, label, legend and world toggle apart, on the map and on the screen', async ({ page }) => {
            const { map, parts } = await measure(page);
            const screen = { left: 0, top: 0, right: MOBILE_VIEWPORT.width, bottom: MOBILE_VIEWPORT.height };
            expect(isWithin(map, screen), 'the map leaves the screen').toBe(true);
            for (const [index, { selector, box }] of parts.entries()) {
                expect(isWithin(box, map), `${selector} leaves the map`).toBe(true);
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
